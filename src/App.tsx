import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArchitectureView } from './components/ArchitectureView';
import { AttestationView } from './components/AttestationView';
import { ChatbotView } from './components/ChatbotView';
import { MultimodalLabView } from './components/MultimodalLabView';
import { LiquidGlassLabView } from './components/LiquidGlassLabView';
import { Sidebar } from './components/Sidebar';
import { StoryEngineView } from './components/StoryEngineView';
import { TopBar, type WorkspaceTab } from './components/TopBar';
import {
  type AuditEntry,
  buildMerkleTree,
  canonicalizeJson,
  hashLeaf,
} from './domain/attestation';
import { STORY_CASES } from './domain/blueprintData';
import {
  DialogueCubit,
  type DialogueState,
  type StorageDriverType,
  createStorageAdapter,
} from './domain/storyEngine';

function getInitialTab(): WorkspaceTab {
  if (typeof window === 'undefined') return 'architecture';
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (
    tab === 'architecture' ||
    tab === 'story-engine' ||
    tab === 'attestation' ||
    tab === 'multimodal-lab' ||
    tab === 'material-lab' ||
    tab === 'assistant'
  ) {
    return tab;
  }
  if (params.get('autostart') === '1') {
    return 'story-engine';
  }
  return 'architecture';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(getInitialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [activeCaseId, setActiveCaseId] = useState<string>(STORY_CASES[0].id);
  const [storageDriver, setStorageDriver] = useState<StorageDriverType>('persistentLocal');

  const storageAdapter = useMemo(
    () => createStorageAdapter(storageDriver),
    [storageDriver],
  );
  const cubit = useMemo(() => new DialogueCubit(storageAdapter), [storageAdapter]);

  const activeCase = useMemo(
    () => STORY_CASES.find((c) => c.id === activeCaseId) ?? STORY_CASES[0],
    [activeCaseId],
  );

  const [dialogueState, setDialogueState] = useState<DialogueState>(() =>
    cubit.loadCase(activeCase),
  );

  useEffect(() => {
    setDialogueState(cubit.loadCase(activeCase));
  }, [cubit, activeCase]);

  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [merkleRoot, setMerkleRoot] = useState<string>(
    '0000000000000000000000000000000000000000000000000000000000000000',
  );
  const [merkleLevels, setMerkleLevels] = useState<string[][]>([]);

  const [chatPrefill, setChatPrefill] = useState<string | null>(null);

  const appendAuditEvent = useCallback(
    async (eventType: string, caseId: string, payload: Record<string, unknown>) => {
      const timestampIso = new Date().toISOString();
      const fullPayload = { eventType, caseId, ...payload };
      const canonicalJcs = canonicalizeJson(fullPayload);
      const leafHash = await hashLeaf(canonicalJcs);

      let signatureHex = leafHash;
      let publicKeyHex = 'local_offline_session';
      let signedMessage = leafHash;
      let attested = false;
      try {
        const nonce =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `nonce_${Date.now()}`;
        const timestampMs = Date.now();
        const res = await fetch('/api/attestation/sign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ payloadHash: leafHash, nonce, timestampMs }),
        });
        if (res.ok) {
          const data = await res.json();
          signatureHex = data.signatureHex;
          publicKeyHex = data.publicKeyHex;
          signedMessage = data.signedMessage || leafHash;
          attested = true;
        }
      } catch {
        // Offline fallback keeps local deterministic digest
      }

      setAuditEntries((prev) => {
        const nextEntry: AuditEntry = {
          sequence: prev.length + 1,
          eventType,
          caseId,
          payload: fullPayload,
          canonicalJcs,
          leafHash,
          signedMessage,
          signatureHex,
          publicKeyHex,
          stage: attested ? 'L4_CRYPTO_ATTESTED' : 'L2_SANDBOX_MUTATED',
          timestampIso,
        };
        return [...prev, nextEntry];
      });
    },
    [],
  );

  // Seed baseline genesis audit entries once on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      const seedEvents = [
        {
          eventType: 'BOOT_ATTESTATION',
          caseId: 'case_001',
          payload: { driver: 'persistentLocal', spec: 'bad_girls_chat' },
        },
        {
          eventType: 'GRAPH_VALIDATED',
          caseId: 'case_001',
          payload: { startNodeId: 'node_01_briefing', reachableNodes: 5 },
        },
      ];
      const built: AuditEntry[] = [];
      for (let i = 0; i < seedEvents.length; i++) {
        const item = seedEvents[i];
        const canonicalJcs = canonicalizeJson({
          eventType: item.eventType,
          caseId: item.caseId,
          ...item.payload,
        });
        const leafHash = await hashLeaf(canonicalJcs);
        let signatureHex = leafHash;
        let publicKeyHex = 'session_key';
        let signedMessage = leafHash;
        let attested = false;
        try {
          const nonce =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `seed_${i}_${Date.now()}`;
          const timestampMs = Date.now();
          const res = await fetch('/api/attestation/sign', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ payloadHash: leafHash, nonce, timestampMs }),
          });
          if (res.ok) {
            const d = await res.json();
            signatureHex = d.signatureHex;
            publicKeyHex = d.publicKeyHex;
            signedMessage = d.signedMessage || leafHash;
            attested = true;
          }
        } catch {
          // ignore if offline
        }
        built.push({
          sequence: i + 1,
          eventType: item.eventType,
          caseId: item.caseId,
          payload: item.payload,
          canonicalJcs,
          leafHash,
          signedMessage,
          signatureHex,
          publicKeyHex,
          stage: attested ? 'L4_CRYPTO_ATTESTED' : 'L2_SANDBOX_MUTATED',
          timestampIso: new Date().toISOString(),
        });
      }
      if (mounted) {
        setAuditEntries(built);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Recompute domain-separated Merkle tree whenever auditEntries updates
  useEffect(() => {
    if (auditEntries.length === 0) return;
    buildMerkleTree(auditEntries.map((e) => e.canonicalJcs)).then((tree) => {
      setMerkleRoot(tree.root);
      setMerkleLevels(tree.levels);
    });
  }, [auditEntries]);

  function handleSelectChoice(choiceId: string) {
    const result = cubit.selectChoice(activeCase, choiceId);
    setDialogueState(result.state);
    void appendAuditEvent('CHOICE_APPLIED', activeCase.id, {
      choiceId: result.selectedChoice.id,
      nextNodeId: result.selectedChoice.nextNodeId ?? result.selectedChoice.endingId ?? 'end',
      unlockedClueId: result.newlyUnlockedClue?.id ?? null,
    });
  }

  function handleResetCase() {
    const fresh = cubit.resetCase(activeCase);
    setDialogueState(fresh);
    void appendAuditEvent('CASE_RESET', activeCase.id, {
      startNodeId: activeCase.startNodeId,
    });
  }

  function handleSendTranscriptToChat(transcriptText: string) {
    setChatPrefill(`Analyze this transcribed field audio memo in the context of Case ${activeCase.code}:\n\n"${transcriptText}"`);
    setActiveTab('assistant');
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPrimaryAction={() => setActiveTab('story-engine')}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((v) => !v)}
      />

      <div className="flex-1 flex">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          cases={STORY_CASES}
          activeCaseId={activeCaseId}
          onSelectCase={(id) => {
            setActiveCaseId(id);
            setActiveTab('story-engine');
          }}
          storageDriver={storageDriver}
          onChangeStorageDriver={setStorageDriver}
          unlockedClueCount={dialogueState.unlockedClues.length}
          auditCount={auditEntries.length}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1280px] mx-auto w-full">
          {activeTab === 'architecture' && (
            <ArchitectureView
              activeCase={activeCase}
              onOpenStoryEngine={() => setActiveTab('story-engine')}
            />
          )}

          {activeTab === 'story-engine' && (
            <StoryEngineView
              activeCase={activeCase}
              dialogueState={dialogueState}
              clueManager={cubit.clueManager}
              storageDriver={storageDriver}
              onSelectChoice={handleSelectChoice}
              onResetCase={handleResetCase}
              onSelectCase={setActiveCaseId}
              allCases={STORY_CASES}
            />
          )}

          {activeTab === 'attestation' && (
            <AttestationView
              auditEntries={auditEntries}
              merkleRoot={merkleRoot}
              merkleLevels={merkleLevels}
              onAppendManualEvent={(eventType, payload) =>
                appendAuditEvent(eventType, activeCase.id, payload)
              }
            />
          )}

          {activeTab === 'multimodal-lab' && (
            <MultimodalLabView
              onSendTranscriptToChat={handleSendTranscriptToChat}
            />
          )}

          {activeTab === 'material-lab' && <LiquidGlassLabView />}

          {activeTab === 'assistant' && (
            <ChatbotView
              prefillMessage={chatPrefill}
              onConsumePrefill={() => setChatPrefill(null)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
