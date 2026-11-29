import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderSearch,
  KeyRound,
  Lock,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { CaseEntity } from '../domain/blueprintData';
import {
  type GenUIValidationResult,
  type TrustedGenUIWidget,
  validateGenUIPayload,
} from '../domain/genUiCatalog';
import {
  ClueManager,
  type DialogueState,
  type StorageDriverType,
} from '../domain/storyEngine';
import { ClueSheet } from './ClueSheet';
import { geminiBridge } from '../domain/geminiBridgeClient';

interface StoryEngineViewProps {
  activeCase: CaseEntity;
  dialogueState: DialogueState;
  clueManager: ClueManager;
  storageDriver: StorageDriverType;
  onSelectChoice: (choiceId: string) => void;
  onResetCase: () => void;
  onSelectCase: (caseId: string) => void;
  allCases: CaseEntity[];
}

export function StoryEngineView({
  activeCase,
  dialogueState,
  clueManager,
  storageDriver,
  onSelectChoice,
  onResetCase,
  onSelectCase,
  allCases,
}: StoryEngineViewProps) {
  const [clueSheetOpen, setClueSheetOpen] = useState(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const [genUiJson, setGenUiJson] = useState<string>(() =>
    JSON.stringify(
      [
        {
          type: 'CaseSummaryCard',
          title: activeCase.title,
          subtitle: activeCase.synopsis,
          riskLevel: 'Elevated',
          recommendedAction: 'Inspect initial evidence paths before confronting suspects.',
        },
        {
          type: 'SuspectDossier',
          name: 'Soren Kael',
          role: 'Systems Custodian',
          alibiStatus: 'Unverified',
          keyObservation: 'Ed25519 signature timestamp trails midnight lockdown by 3 minutes.',
        },
      ],
      null,
      2,
    ),
  );
  const [lastCaseSync, setLastCaseSync] = useState(activeCase.id);
  if (activeCase.id !== lastCaseSync) {
    setLastCaseSync(activeCase.id);
    setGenUiJson(
      JSON.stringify(
        [
          {
            type: 'CaseSummaryCard',
            title: activeCase.title,
            subtitle: activeCase.synopsis,
            riskLevel: 'Elevated',
            recommendedAction: 'Inspect initial evidence paths before confronting suspects.',
          },
        ],
        null,
        2,
      ),
    );
  }

  const [genUiLoading, setGenUiLoading] = useState(false);
  const [genUiError, setGenUiError] = useState<string | null>(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [dialogueState.transcript.length]);

  let genUiResult: GenUIValidationResult;
  try {
    const parsed = JSON.parse(genUiJson);
    genUiResult = validateGenUIPayload(parsed);
  } catch (err) {
    genUiResult = {
      valid: false,
      widgets: [],
      rejectedCount: 1,
      errors: [err instanceof Error ? err.message : 'Invalid JSON'],
    };
  }

  async function handleGenerateDynamicCard() {
    setGenUiLoading(true);
    setGenUiError(null);
    try {
      const nodeText =
        dialogueState.status === 'nodeActive'
          ? `${dialogueState.currentNode.speakerName}: ${dialogueState.currentNode.text}`
          : dialogueState.ending.epilogue;

      const data = await geminiBridge.generateGenUiCard({
        caseTitle: activeCase.title,
        nodeText,
        unlockedClues: dialogueState.unlockedClues.map((c) => c.title),
      });
      const nextWidgets = [data.widget];
      setGenUiJson(JSON.stringify(nextWidgets, null, 2));
    } catch (err) {
      setGenUiError(err instanceof Error ? err.message : 'Failed to generate GenUI card');
    } finally {
      setGenUiLoading(false);
    }
  }

  function handleTestUntrustedWidget() {
    setGenUiJson(
      JSON.stringify(
        [
          {
            type: 'ArbitraryScriptWidget',
            html: '<script>alert("blocked")</script>',
          },
          {
            type: 'TimelineBeat',
            timestamp: '23:55',
            actor: 'Elena Rostova',
            eventSummary: 'Trusted catalog entry rendered safely while untrusted widget is blocked.',
          },
        ],
        null,
        2,
      ),
    );
  }

  const unlockedIds = new Set(dialogueState.unlockedClues.map((c) => c.id));

  return (
    <div className="space-y-6">
      {/* Case Header Banner */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-4 relative min-h-48 bg-slate-900">
            <img
              src={activeCase.coverImageUrl}
              alt={`${activeCase.title} dossier scene`}
              referrerPolicy="no-referrer"
              className="w-full h-48 lg:h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/25 to-transparent flex flex-col justify-end p-4">
              <div className="text-xs font-mono text-slate-200">{activeCase.code}</div>
              <div className="font-display text-lg font-bold text-white">
                {activeCase.title}
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 p-5 lg:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-500">
                  DialogueCubit Finite State Machine · Adapter:{' '}
                  {storageDriver === 'persistentLocal' ? 'Persistent Local' : 'In-Memory'} ·{' '}
                  {activeCase.nodes.length} Nodes
                </span>
                <div className="flex items-center gap-2">
                  {allCases.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectCase(c.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                        c.id === activeCase.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {c.code}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">{activeCase.synopsis}</p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="text-xs text-slate-600 tabular-nums">
                Discovered Clues:{' '}
                <strong className="font-mono text-slate-900">
                  {dialogueState.unlockedClues.length}/{activeCase.clues.length}
                </strong>{' '}
                · Decisions Made:{' '}
                <strong className="font-mono text-slate-900">
                  {dialogueState.choiceHistory.length}
                </strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setClueSheetOpen(true)}
                  className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-900 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
                >
                  <FolderSearch className="w-3.5 h-3.5" />
                  Evidence Locker ({dialogueState.unlockedClues.length})
                </button>
                <button
                  type="button"
                  onClick={onResetCase}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Case
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Dual UI Surfaces: Deterministic ChatScreen + Dynamic GenUI Surface */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Compiled Deterministic ChatScreen */}
        <section
          aria-label="Deterministic ChatScreen"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Deterministic UI Surface · ChatScreen
              </h2>
              <p className="text-xs text-slate-500">
                {dialogueState.status === 'nodeActive'
                  ? `Active Node: ${dialogueState.currentNode.id}`
                  : `Ending Reached: ${dialogueState.ending.id}`}
              </p>
            </div>
            <span className="text-xs font-mono text-slate-600">
              {dialogueState.status === 'nodeActive' ? 'DialogueNodeActive' : 'DialogueEndingReached'}
            </span>
          </div>

          {/* Scrollable MessageBubble Transcript */}
          <div className="p-5 space-y-4 max-h-[460px] overflow-y-auto bg-white">
            {dialogueState.transcript.map((entry) => {
              if (entry.kind === 'playerChoice') {
                return (
                  <div key={entry.id} className="flex justify-end">
                    <div className="max-w-[85%] bg-slate-900 text-white px-4 py-2.5 rounded-xl text-sm">
                      {entry.text}
                    </div>
                  </div>
                );
              }
              if (entry.kind === 'clueUnlocked') {
                return (
                  <div
                    key={entry.id}
                    className="flex items-start gap-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-950"
                  >
                    <KeyRound className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="text-xs space-y-0.5">
                      <div className="font-semibold">Clue Unlocked: {entry.clueTitle}</div>
                      <div className="text-amber-900">{entry.text}</div>
                    </div>
                  </div>
                );
              }
              return (
                <div key={entry.id} className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-full overflow-hidden bg-slate-200 shrink-0 border border-slate-200">
                    {entry.avatarUrl ? (
                      <img
                        src={entry.avatarUrl}
                        alt={entry.speakerName ?? 'Character portrait'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-baseline gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">{entry.speakerName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.speakerRole}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{entry.timestamp}</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-800 leading-relaxed">
                      {entry.text}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={transcriptEndRef} />
          </div>

          {/* ChoiceBar or Ending Card */}
          <div className="p-5 border-t border-slate-200 bg-slate-50">
            {dialogueState.status === 'nodeActive' ? (
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-600">
                  ChoiceBar · Select Next Narrative Branch
                </div>
                <div className="space-y-2">
                  {dialogueState.availableChoices.map((item) => (
                    <button
                      key={item.choice.id}
                      type="button"
                      disabled={!item.unlocked}
                      onClick={() => onSelectChoice(item.choice.id)}
                      className={`w-full text-left px-4 py-3 rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                        item.unlocked
                          ? 'bg-white border-slate-200 text-slate-900 hover:border-blue-600 hover:bg-blue-50/40'
                          : 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium">{item.choice.label}</div>
                        {!item.unlocked && item.lockReason ? (
                          <div className="text-xs text-amber-700 font-medium">
                            Locked: {item.lockReason}
                          </div>
                        ) : item.choice.unlockClueId && !unlockedIds.has(item.choice.unlockClueId) ? (
                          <div className="text-xs text-blue-700">
                            Yields new evidence clue
                          </div>
                        ) : null}
                      </div>
                      {!item.unlocked && <Lock className="w-4 h-4 text-slate-400 shrink-0" />}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    Ending Reached · {dialogueState.ending.classification}
                  </div>
                  <span className="font-mono text-xs text-slate-500">
                    {dialogueState.ending.id}
                  </span>
                </div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {dialogueState.ending.title}
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {dialogueState.ending.epilogue}
                </p>
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={onResetCase}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Replay Case
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Dynamic GenUI Trusted Catalog Surface */}
        <section
          aria-label="Generative UI Trusted Surface"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Dynamic GenUI Surface · Trusted Catalog
              </h2>
              <p className="text-xs text-slate-500">
                Only pre-registered catalog components can render
              </p>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={genUiLoading}
                onClick={handleGenerateDynamicCard}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {genUiLoading ? 'Streaming Card...' : 'Generate Scene Card (Flash Lite)'}
              </button>
              <button
                type="button"
                onClick={handleTestUntrustedWidget}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Test Untrusted Block
              </button>
            </div>

            {genUiError && (
              <div
                role="alert"
                className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3"
              >
                {genUiError}
              </div>
            )}

            {genUiResult.rejectedCount > 0 && (
              <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                <div className="font-semibold">
                  Trusted Catalog Guard: Blocked {genUiResult.rejectedCount} invalid item(s)
                </div>
                {genUiResult.errors.map((err, i) => (
                  <div key={i} className="font-mono">
                    {err}
                  </div>
                ))}
              </div>
            )}

            {/* Rendered Trusted Catalog Widgets */}
            <div className="space-y-3">
              {genUiResult.widgets.map((widget, idx) => (
                <TrustedWidgetRenderer key={idx} widget={widget} />
              ))}
            </div>

            {/* Editable GenUI Stream Inspector */}
            <div className="pt-3 border-t border-slate-100">
              <label
                htmlFor="genui-json-input"
                className="text-xs font-semibold text-slate-600 block mb-1.5"
              >
                GenUI Layout JSON Stream
              </label>
              <textarea
                id="genui-json-input"
                value={genUiJson}
                onChange={(e) => setGenUiJson(e.target.value)}
                spellCheck={false}
                className="w-full h-40 font-mono text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3 focus:outline-2 focus:outline-blue-600"
              />
            </div>
          </div>
        </section>
      </div>

      <ClueSheet
        open={clueSheetOpen}
        onClose={() => setClueSheetOpen(false)}
        activeCase={activeCase}
        unlockedClues={dialogueState.unlockedClues}
        unlockedClueTimeline={dialogueState.unlockedClueTimeline}
        choiceHistory={dialogueState.choiceHistory}
        clueManager={clueManager}
      />
    </div>
  );
}

function TrustedWidgetRenderer({ widget }: { widget: TrustedGenUIWidget }) {
  switch (widget.type) {
    case 'CaseSummaryCard':
      return (
        <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono">CaseSummaryCard</span>
            <span
              className={`font-semibold ${
                widget.riskLevel === 'Critical'
                  ? 'text-red-700'
                  : widget.riskLevel === 'Elevated'
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              Risk: {widget.riskLevel}
            </span>
          </div>
          <h3 className="font-display text-sm font-semibold text-slate-900">{widget.title}</h3>
          <p className="text-xs text-slate-700 leading-relaxed">{widget.subtitle}</p>
          <div className="pt-2 border-t border-slate-200 text-xs text-slate-800">
            <strong>Next Action:</strong> {widget.recommendedAction}
          </div>
        </div>
      );
    case 'EvidenceSpotlight':
      return (
        <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono">EvidenceSpotlight</span>
            <span>{widget.category}</span>
          </div>
          <div className="text-sm font-semibold text-slate-900">{widget.clueTitle}</div>
          <p className="text-xs text-slate-700">{widget.cryptographicNote}</p>
        </div>
      );
    case 'TimelineBeat':
      return (
        <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
            <span>TimelineBeat</span>
            <span className="tabular-nums">{widget.timestamp}</span>
          </div>
          <div className="text-sm font-semibold text-slate-900">{widget.actor}</div>
          <p className="text-xs text-slate-700">{widget.eventSummary}</p>
        </div>
      );
    case 'SuspectDossier':
      return (
        <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono">SuspectDossier</span>
            <span>Alibi: {widget.alibiStatus}</span>
          </div>
          <div className="text-sm font-semibold text-slate-900">
            {widget.name} · <span className="font-normal text-slate-600">{widget.role}</span>
          </div>
          <p className="text-xs text-slate-700">{widget.keyObservation}</p>
        </div>
      );
  }
}
