import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Send, Trash2, X } from 'lucide-react';
import { geminiBridge } from '../domain/geminiBridgeClient';
import {
  type BrainBackendType,
  DEFAULT_BRAIN_ENDPOINTS,
  getActiveBrain,
  setActiveBrain,
} from '../lib/byokVault';

export interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  model?: string;
  backend?: BrainBackendType;
  elapsedMs?: number;
  attachmentName?: string;
}

const MODEL_OPTIONS: Array<{
  id: string;
  backend: BrainBackendType;
  endpointId: string;
  label: string;
  purpose: string;
}> = [
  {
    id: 'gemini-4-hydrogen',
    backend: 'frontier',
    endpointId: 'gemini-hydrogen',
    label: 'Gemini 4 Hydrogen',
    purpose: 'General tasks & balanced narrative assistance (Frontier)',
  },
  {
    id: 'gemini-4-carbon',
    backend: 'frontier',
    endpointId: 'gemini-carbon',
    label: 'Gemini 4 Carbon (High Thinking)',
    purpose: 'Deep reasoning & architectural proofs (ThinkingLevel.HIGH)',
  },
  {
    id: 'gemini-4-neon',
    backend: 'frontier',
    endpointId: 'gemini-neon',
    label: 'Gemini 4 Neon',
    purpose: 'Complex interactive reasoning & multimodal analysis',
  },
  {
    id: 'gemini-3.1-flash-lite',
    backend: 'frontier',
    endpointId: 'gemini-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    purpose: 'Low-latency fast responses',
  },
  {
    id: 'dolphin-2.9-70b',
    backend: 'uncensored_api',
    endpointId: 'open-uncensored',
    label: 'Uncensored API Route (Dolphin 2.9)',
    purpose: 'OpenRouter / OpenAI-compatible uncensored creative engine',
  },
  {
    id: 'local-gguf-q4',
    backend: 'local_archive',
    endpointId: 'local-archive',
    label: 'Local Offline Archive (GGUF Q4)',
    purpose: 'Zero-network offline SPSC ring-buffer preview route',
  },
];

const ROLE_PRESETS = [
  {
    id: 'architect',
    label: 'FFCA Systems Architect',
    instruction:
      'You are an FFCA Clean Architecture principal engineer specializing in Dart/Flutter monorepos, Drift SQLite persistence, and FFI isolate streaming.',
  },
  {
    id: 'narrative',
    label: 'Narrative Graph Designer',
    instruction:
      'You are an interactive fiction systems designer helping craft branching mystery dialogue trees, clue prerequisites, and deterministic endings.',
  },
  {
    id: 'security',
    label: 'Zero-Trust Security Auditor',
    instruction:
      'You are a zero-trust cryptographic engineer specializing in Ed25519 signing, RFC 8785 JCS canonicalization, and domain-separated Merkle rollups.',
  },
  {
    id: 'fast',
    label: 'Fast Spec Assistant',
    instruction:
      'You are a concise, fast technical reference assistant. Answer directly in tight bullet points.',
  },
] as const;

interface ChatbotViewProps {
  prefillMessage?: string | null;
  onConsumePrefill: () => void;
}

export function ChatbotView({ prefillMessage, onConsumePrefill }: ChatbotViewProps) {
  const [selectedModel, setSelectedModel] = useState<string>(() => getActiveBrain().modelId);
  const [selectedBackend, setSelectedBackend] = useState<BrainBackendType>(
    () => getActiveBrain().backend,
  );
  const [selectedPreset, setSelectedPreset] = useState<string>(ROLE_PRESETS[0].id);
  const [systemInstruction, setSystemInstruction] = useState<string>(
    ROLE_PRESETS[0].instruction,
  );
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome-1',
      role: 'model',
      model: 'gemini-4-hydrogen',
      backend: 'frontier',
      text: 'Mercurysi Assistant ready. Hot-swap between Gemini 4 Frontier tiers, OpenRouter uncensored endpoints, or the Local Offline Archive right from this panel or the TopBar Vault.',
    },
  ]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<{
    name: string;
    data: string;
    mimeType: string;
  } | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncBrain = () => {
      const ep = getActiveBrain();
      setSelectedModel(ep.modelId);
      setSelectedBackend(ep.backend);
    };
    window.addEventListener('mercurysi-vault-updated', syncBrain);
    return () => window.removeEventListener('mercurysi-vault-updated', syncBrain);
  }, []);

  useEffect(() => {
    if (prefillMessage) {
      setDraft(prefillMessage);
      onConsumePrefill();
    }
  }, [prefillMessage, onConsumePrefill]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [turns.length]);

  function handleSelectBrainOption(option: (typeof MODEL_OPTIONS)[number]) {
    setSelectedModel(option.id);
    setSelectedBackend(option.backend);
    const matchingEndpoint =
      DEFAULT_BRAIN_ENDPOINTS.find((ep) => ep.id === option.endpointId) ?? {
        id: option.endpointId,
        label: option.label,
        backend: option.backend,
        modelId: option.id,
      };
    setActiveBrain(matchingEndpoint);
  }

  function handlePresetChange(presetId: string) {
    setSelectedPreset(presetId);
    const found = ROLE_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setSystemInstruction(found.instruction);
      if (presetId === 'fast') {
        const fastOpt = MODEL_OPTIONS.find((m) => m.id === 'gemini-3.1-flash-lite');
        if (fastOpt) handleSelectBrainOption(fastOpt);
      } else if (presetId === 'security') {
        const secOpt = MODEL_OPTIONS.find((m) => m.id === 'gemini-4-carbon');
        if (secOpt) handleSelectBrainOption(secOpt);
      }
    }
  }

  function handleAttachImage(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      setAttachment({
        name: file.name,
        mimeType: file.type || 'image/jpeg',
        data: comma >= 0 ? result.slice(comma + 1) : result,
      });
    };
    reader.readAsDataURL(file);
  }

  async function handleSend() {
    const trimmed = draft.trim();
    if (!trimmed || sending) return;

    setErrorMsg(null);
    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      attachmentName: attachment?.name,
    };

    const historyForApi = turns
      .filter((t) => t.id !== 'welcome-1')
      .map((t) => ({ role: t.role, text: t.text }));

    setTurns((prev) => [...prev, userTurn]);
    setDraft('');
    const currentAttachment = attachment;
    setAttachment(null);
    setSending(true);

    try {
      const data = await geminiBridge.chat({
        model: selectedModel,
        backend: selectedBackend,
        systemInstruction,
        history: historyForApi,
        message: trimmed,
        attachment: currentAttachment
          ? { data: currentAttachment.data, mimeType: currentAttachment.mimeType }
          : undefined,
      });
      setTurns((prev) => [
        ...prev,
        {
          id: `m_${Date.now()}`,
          role: 'model',
          text: data.text || '(No response text)',
          model: data.model,
          backend: data.backend ?? selectedBackend,
          elapsedMs: data.elapsedMs,
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            Hot-Swappable Multi-Brain Router · Role Personas · Zero-Network Archive
          </div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-tight text-slate-900">
            Architect &amp; Narrative Chatbot
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setTurns(turns.slice(0, 1))}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 w-fit"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear Thread
        </button>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Config Column */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div>
            <span className="text-xs font-semibold text-slate-600 block mb-2">
              Hot-Swappable Brain Routing
            </span>
            <div className="space-y-1.5">
              {MODEL_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectBrainOption(m)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors ${
                    selectedModel === m.id && selectedBackend === m.backend
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-semibold">{m.label}</div>
                  <div
                    className={`text-[11px] mt-0.5 ${
                      selectedModel === m.id && selectedBackend === m.backend
                        ? 'text-slate-300'
                        : 'text-slate-500'
                    }`}
                  >
                    {m.purpose}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2">
            <label
              htmlFor="role-preset-select"
              className="text-xs font-semibold text-slate-600 block"
            >
              System Role Persona
            </label>
            <select
              id="role-preset-select"
              value={selectedPreset}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="w-full text-sm bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:outline-2 focus:outline-blue-600"
            >
              {ROLE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            <label
              htmlFor="system-instruction-box"
              className="text-xs font-semibold text-slate-600 block pt-2"
            >
              Active System Instruction
            </label>
            <textarea
              id="system-instruction-box"
              value={systemInstruction}
              onChange={(e) => setSystemInstruction(e.target.value)}
              rows={4}
              className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus:outline-2 focus:outline-blue-600"
            />
          </div>
        </aside>

        {/* Right Scrollable Multi-Turn Thread */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
            <span className="font-mono font-medium text-slate-900">
              Active Brain: {selectedModel} ({selectedBackend})
            </span>
            <span className="tabular-nums">
              {turns.length} {turns.length === 1 ? 'turn' : 'turns'} in history
            </span>
          </div>

          <div className="p-5 space-y-4 h-[440px] overflow-y-auto">
            {turns.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col ${
                  turn.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    turn.role === 'user'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-50 border border-slate-200 text-slate-800'
                  }`}
                >
                  {turn.attachmentName && (
                    <div className="text-[11px] font-mono opacity-80 mb-1">
                      Attached: {turn.attachmentName}
                    </div>
                  )}
                  <div className="whitespace-pre-wrap">{turn.text}</div>
                </div>
                {turn.role === 'model' && (
                  <div className="text-[11px] font-mono text-slate-400 mt-1 px-1">
                    {turn.model}
                    {typeof turn.elapsedMs === 'number' ? ` · ${turn.elapsedMs} ms` : ''}
                  </div>
                )}
              </div>
            ))}
            {sending && (
              <div className="text-xs font-mono text-slate-500">
                {selectedModel === 'gemini-4-carbon'
                  ? 'Reasoning deeply with Gemini 4 Carbon (ThinkingLevel.HIGH)...'
                  : `Generating response (${selectedModel})...`}
              </div>
            )}
            <div ref={threadEndRef} />
          </div>

          {errorMsg && (
            <div role="alert" className="mx-5 mb-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3">
              {errorMsg}
            </div>
          )}

          <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-2">
            {attachment && (
              <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-white border border-slate-200 rounded-md text-xs text-slate-700">
                <span>{attachment.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  aria-label="Remove attached image"
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-center gap-2"
            >
              <label
                title="Attach image"
                className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <ImagePlus className="w-4 h-4" />
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => handleAttachImage(e.target.files?.[0])}
                />
              </label>

              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask about FFCA layers, story branching, or paste a transcript..."
                aria-label="Chat message input"
                className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-blue-600"
              />

              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
                Send
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
