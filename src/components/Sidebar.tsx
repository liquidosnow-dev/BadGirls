import {
  BookOpen,
  Bot,
  Database,
  Layers,
  MessageSquare,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CaseEntity } from '../domain/blueprintData';
import type { StorageDriverType } from '../domain/storyEngine';
import type { WorkspaceTab } from './TopBar';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  cases: CaseEntity[];
  activeCaseId: string;
  onSelectCase: (caseId: string) => void;
  storageDriver: StorageDriverType;
  onChangeStorageDriver: (driver: StorageDriverType) => void;
  unlockedClueCount: number;
  auditCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const WORKSPACE_LINKS: {
  id: WorkspaceTab;
  index: string;
  label: string;
  icon: typeof Layers;
}[] = [
  { id: 'architecture', index: '01', label: 'Blueprint & FFCA', icon: Layers },
  { id: 'story-engine', index: '02', label: 'Story Engine', icon: MessageSquare },
  { id: 'attestation', index: '03', label: 'Attestation & SPSC', icon: ShieldCheck },
  { id: 'multimodal-lab', index: '04', label: 'Multimodal Lab', icon: Sparkles },
  { id: 'skill-registry', index: '05', label: 'Skill Registry', icon: BookOpen },
  { id: 'assistant', index: '06', label: 'Gemini Chatbot', icon: Bot },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  cases,
  activeCaseId,
  onSelectCase,
  storageDriver,
  onChangeStorageDriver,
  unlockedClueCount,
  auditCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const content = (
    <div className="flex flex-col h-full justify-between p-4 bg-white border-r border-slate-200">
      <div className="space-y-6">
        <div>
          <p className="px-2.5 text-xs font-semibold text-slate-500 mb-2">
            Studio Modules
          </p>
          <nav aria-label="Workspace sidebar" className="space-y-1">
            {WORKSPACE_LINKS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.id);
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left focus-visible:outline-2 focus-visible:outline-blue-600 ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {item.index}. {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-200">
          <p className="px-2.5 text-xs font-semibold text-slate-500 mb-2">
            Active Story Asset
          </p>
          <div className="space-y-1.5">
            {cases.map((c) => {
              const selected = c.id === activeCaseId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onSelectCase(c.id);
                    onCloseMobile();
                  }}
                  className={`w-full px-3 py-2 rounded-lg text-left border transition-colors ${
                    selected
                      ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-mono text-slate-500">{c.code}</div>
                  <div className="text-sm font-medium truncate">{c.title}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200">
          <div className="flex items-center gap-2 px-1 mb-2">
            <Database className="w-3.5 h-3.5 text-slate-500" />
            <span className="text-xs font-semibold text-slate-500">
              Storage Adapter
            </span>
          </div>
          <div
            role="group"
            aria-label="Select storage adapter driver"
            className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
          >
            <button
              type="button"
              onClick={() => onChangeStorageDriver('persistentLocal')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                storageDriver === 'persistentLocal'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Persistent
            </button>
            <button
              type="button"
              onClick={() => onChangeStorageDriver('inMemory')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                storageDriver === 'inMemory'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              In-Memory
            </button>
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-200 text-xs text-slate-600 space-y-1.5 px-1">
        <div className="flex items-center justify-between">
          <span>Clues Unlocked</span>
          <span className="font-mono tabular-nums font-medium text-slate-900">
            {unlockedClueCount}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Attested Events</span>
          <span className="font-mono tabular-nums font-medium text-slate-900">
            {auditCount}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Reference Suite</span>
          <span className="font-mono tabular-nums text-slate-700">
            bad_girls_chat
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 min-h-[calc(100vh-4rem)]">
        <div className="sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto">
          {content}
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full overflow-y-auto bg-white">
            {content}
          </div>
        </div>
      )}
    </>
  );
}
