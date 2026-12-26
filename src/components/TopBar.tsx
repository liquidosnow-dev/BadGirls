import { useEffect, useState } from 'react';
import { Cpu, KeyRound, Menu, X } from 'lucide-react';
import {
  DEFAULT_BRAIN_ENDPOINTS,
  getActiveBrain,
  getByokKeys,
  setActiveBrain,
  setByokKeys,
} from '../lib/byokVault';

export type WorkspaceTab =
  | 'architecture'
  | 'story-engine'
  | 'attestation'
  | 'multimodal-lab'
  | 'material-lab'
  | 'skill-registry'
  | 'assistant';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onPrimaryAction: () => void;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'architecture', label: 'Architecture' },
  { id: 'story-engine', label: 'Story Engine' },
  { id: 'attestation', label: 'Attestation' },
  { id: 'multimodal-lab', label: 'Multimodal Lab' },
  { id: 'material-lab', label: 'Material Lab' },
  { id: 'skill-registry', label: 'Skills' },
  { id: 'assistant', label: 'Chatbot' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onPrimaryAction,
  mobileMenuOpen,
  onToggleMobileMenu,
}: TopBarProps) {
  const [vaultOpen, setVaultOpen] = useState(false);
  const [keys, setKeys] = useState(() => getByokKeys());
  const [brain, setBrain] = useState(() => getActiveBrain());
  const [geminiDraft, setGeminiDraft] = useState(keys.geminiKey);
  const [openDraft, setOpenDraft] = useState(keys.openKey);

  useEffect(() => {
    const sync = () => {
      const nextKeys = getByokKeys();
      setKeys(nextKeys);
      setGeminiDraft(nextKeys.geminiKey);
      setOpenDraft(nextKeys.openKey);
      setBrain(getActiveBrain());
    };
    window.addEventListener('mercurysi-vault-updated', sync);
    return () => window.removeEventListener('mercurysi-vault-updated', sync);
  }, []);

  useEffect(() => {
    if (!vaultOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVaultOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [vaultOpen]);

  const hasAnyKey = Boolean(keys.geminiKey || keys.openKey);

  return (
    <>
      <header className="sticky top-0 z-30 h-16 liquid-glass-surface px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-3 lg:gap-6">
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleMobileMenu}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <a
            href="#architecture"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('architecture');
            }}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Mercurysi Studio
          </a>
        </div>

        <nav aria-label="Primary workspace navigation" className="hidden lg:flex items-center gap-3 xl:gap-5">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1.5 border-b-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 ${
                  active
                    ? 'text-slate-900 border-blue-600'
                    : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setGeminiDraft(keys.geminiKey);
              setOpenDraft(keys.openKey);
              setVaultOpen(true);
            }}
            aria-label="Open Mercurysi Brain Router and BYOK Vault"
            className="liquid-glass-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg text-slate-800 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Cpu className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span className="hidden md:inline max-w-[130px] truncate">
              {brain.label.split(' ')[0]}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] ${
                hasAnyKey ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
              }`}
            >
              <KeyRound className="w-3 h-3" />
              {hasAnyKey ? 'BYOK' : 'Key'}
            </span>
          </button>

          <button
            type="button"
            onClick={onPrimaryAction}
            className="px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <span className="sm:hidden">Play Case</span>
            <span className="hidden sm:inline">Launch Story Engine</span>
          </button>
        </div>
      </header>

      {vaultOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mercurysi-vault-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4"
        >
          <div className="liquid-glass-card w-full max-w-md rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id="mercurysi-vault-title" className="text-base font-bold text-slate-900">
                Mercurysi Brain Router &amp; BYOK Vault
              </h2>
              <button
                type="button"
                onClick={() => setVaultOpen(false)}
                aria-label="Close vault modal"
                className="p-1 text-slate-500 hover:text-slate-800 rounded-md focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="vault-active-brain"
                className="block text-xs font-semibold text-slate-700"
              >
                Active Brain Endpoint
              </label>
              <select
                id="vault-active-brain"
                value={brain.id}
                onChange={(e) => {
                  const found = DEFAULT_BRAIN_ENDPOINTS.find((b) => b.id === e.target.value);
                  if (found) setActiveBrain(found);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white/95 px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              >
                {DEFAULT_BRAIN_ENDPOINTS.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {ep.label} ({ep.backend})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="vault-gemini-key"
                className="block text-xs font-semibold text-slate-700"
              >
                Google AI Studio Key (Frontier)
              </label>
              <input
                id="vault-gemini-key"
                type="password"
                value={geminiDraft}
                onChange={(e) => setGeminiDraft(e.target.value)}
                placeholder="AIzaSy..."
                autoComplete="off"
                className="w-full rounded-lg border border-slate-300 bg-white/95 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-2 focus:outline-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="vault-open-key"
                className="block text-xs font-semibold text-slate-700"
              >
                OpenRouter / Uncensored API Key (Optional)
              </label>
              <input
                id="vault-open-key"
                type="password"
                value={openDraft}
                onChange={(e) => setOpenDraft(e.target.value)}
                placeholder="sk-or-..."
                autoComplete="off"
                className="w-full rounded-lg border border-slate-300 bg-white/95 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-2 focus:outline-blue-600"
              />
            </div>

            <p className="text-[11px] text-slate-600 leading-relaxed">
              Keys live exclusively in tab <code className="font-mono">sessionStorage</code> and
              are injected only on same-origin{' '}
              <code className="font-mono">/api/gemini/*</code> and{' '}
              <code className="font-mono">/api/mercurysi/*</code> routes.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              {hasAnyKey && (
                <button
                  type="button"
                  onClick={() => {
                    setByokKeys('', '');
                    setVaultOpen(false);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg"
                >
                  Revoke All
                </button>
              )}
              <button
                type="button"
                onClick={() => setVaultOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setByokKeys(geminiDraft, openDraft);
                  setVaultOpen(false);
                }}
                className="px-4 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                Save Vault
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
