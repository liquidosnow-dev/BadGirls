import { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Key,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  ATTESTATION_STAGE_ORDER,
  type AttestationStage,
  type AuditEntry,
  STAGE_DESCRIPTIONS,
  advanceAttestationStage,
  defaultEd25519Verifier,
  extractMerkleProof,
  verifyMerkleInclusion,
} from '../domain/attestation';
import { LocalLLMServiceImpl } from '../domain/localLlmBridge';

interface AttestationViewProps {
  auditEntries: AuditEntry[];
  merkleRoot: string;
  merkleLevels: string[][];
  onAppendManualEvent: (eventType: string, payload: Record<string, unknown>) => Promise<void>;
}

export function AttestationView({
  auditEntries,
  merkleRoot,
  merkleLevels,
  onAppendManualEvent,
}: AttestationViewProps) {
  const [stage, setStage] = useState<AttestationStage>('L4_CRYPTO_ATTESTED');
  const [invariantsPass, setInvariantsPass] = useState(true);
  const [stageMessage, setStageMessage] = useState<string | null>(null);
  const [customEventName, setCustomEventName] = useState('POLICY_CHECKPOINT');
  const [signingBusy, setSigningBusy] = useState(false);

  const [proofResult, setProofResult] = useState<{
    sequence: number;
    merkleValid: boolean;
    ed25519Valid: boolean;
    hasSpkiKey: boolean;
    steps: number;
  } | null>(null);

  // Zero-Copy SPSC Ring Buffer & Rust/C++ FFI Isolate Pool powered by LocalLLMServiceImpl
  const [llmBridge] = useState(() => new LocalLLMServiceImpl(8));
  const [telemetry, setTelemetry] = useState(() => llmBridge.getTelemetry());
  const [streamedOutput, setStreamedOutput] = useState<string[]>([]);
  const [streamingBusy, setStreamingBusy] = useState(false);

  function handleAdvanceNext() {
    const idx = ATTESTATION_STAGE_ORDER.indexOf(stage);
    const next = ATTESTATION_STAGE_ORDER[Math.min(idx + 1, ATTESTATION_STAGE_ORDER.length - 1)];
    if (next === stage) {
      setStageMessage('Already at terminal stage L5 · Verified.');
      return;
    }
    const res = advanceAttestationStage(stage, next, invariantsPass);
    if (!res.allowed) {
      setStageMessage(res.reason ?? 'Transition blocked.');
      return;
    }
    setStage(res.nextStage);
    setStageMessage(`Transitioned cleanly to ${STAGE_DESCRIPTIONS[res.nextStage].label}.`);
  }

  function handleResetPipeline() {
    setStage('L0_NOT_RUN');
    setStageMessage('Reset execution state machine to L0 · Not Run.');
  }

  async function handleLogEvent() {
    if (!customEventName.trim()) return;
    setSigningBusy(true);
    try {
      await onAppendManualEvent(customEventName.trim().toUpperCase(), {
        stage,
        invariantsPass,
        driver: 'liquid_os_attestor',
      });
    } finally {
      setSigningBusy(false);
    }
  }

  async function handleVerifyInclusion(index: number, entry: AuditEntry) {
    const proof = extractMerkleProof(merkleLevels, index);
    const hasSpkiKey = /^[a-f0-9]{64}([a-f0-9]{24})?$/i.test(entry.publicKeyHex);
    const [merkleValid, ed25519Valid] = await Promise.all([
      verifyMerkleInclusion(entry.canonicalJcs, proof, merkleRoot),
      hasSpkiKey
        ? defaultEd25519Verifier.verifyAttestation({
            payloadHashHex: entry.leafHash,
            signedMessage: entry.signedMessage,
            signatureHex: entry.signatureHex,
            spkiPublicKeyHex: entry.publicKeyHex,
          })
        : Promise.resolve(false),
    ]);
    setProofResult({
      sequence: entry.sequence,
      merkleValid,
      ed25519Valid,
      hasSpkiKey,
      steps: proof.length,
    });
  }

  function handleProduceToken() {
    if (telemetry.state !== 'Ready') return;
    llmBridge.produceNextToken();
    setTelemetry(llmBridge.getTelemetry());
  }

  function handleConsumeToken() {
    llmBridge.consumeNextFrame();
    setTelemetry(llmBridge.getTelemetry());
  }

  function handleSimulateOomCrash() {
    llmBridge.beginOomRecovery();
    setTelemetry(llmBridge.getTelemetry());
    setTimeout(() => {
      llmBridge.completeOomRespawn();
      setTelemetry(llmBridge.getTelemetry());
    }, 350);
  }

  async function handleStreamPrompt() {
    if (streamingBusy || telemetry.state !== 'Ready') return;
    setStreamingBusy(true);
    const collected: string[] = [];
    try {
      for await (const tok of llmBridge.streamPrompt('attest ledger checkpoint offline')) {
        collected.push(tok);
        setStreamedOutput([...collected]);
        setTelemetry(llmBridge.getTelemetry());
      }
    } finally {
      setStreamingBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="pb-5 border-b border-slate-200 space-y-2">
        <div className="text-xs font-medium text-slate-500">
          Zero-Trust Cryptographic Integrity · LiquidOs Attestation · Native SPSC Ring Buffer
        </div>
        <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-tight text-slate-900">
          Cryptographic Audit Ledger &amp; Native Pipeline
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl">
          Every choice in the Story Engine is serialized with RFC 8785 JCS, signed using the
          server’s Ed25519 key, and rolled into a domain-separated SHA-256 Merkle tree
          (0x00 leaf prefix, 0x01 internal node prefix).
        </p>
      </section>

      {/* 01. 6-Stage Execution State Machine */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 lg:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              01. LiquidOs 6-Stage Fail-Closed State Machine
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Sequential transition gate preventing unverified state mutations
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={invariantsPass}
                onChange={(e) => setInvariantsPass(e.target.checked)}
                className="rounded border-slate-300"
              />
              Invariants Pass
            </label>
            <button
              type="button"
              onClick={handleAdvanceNext}
              className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
            >
              Advance Next Stage
            </button>
            <button
              type="button"
              onClick={handleResetPipeline}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Reset to L0
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          {ATTESTATION_STAGE_ORDER.map((s, idx) => {
            const currentIdx = ATTESTATION_STAGE_ORDER.indexOf(stage);
            const reached = idx <= currentIdx;
            const isCurrent = s === stage;
            return (
              <div
                key={s}
                className={`p-3.5 rounded-lg border transition-colors ${
                  isCurrent
                    ? 'bg-slate-900 text-white border-slate-900'
                    : reached
                      ? 'bg-emerald-50/70 text-slate-900 border-emerald-200'
                      : 'bg-slate-50 text-slate-500 border-slate-200'
                }`}
              >
                <div className="text-xs font-mono font-semibold">
                  {STAGE_DESCRIPTIONS[s].label}
                </div>
                <p
                  className={`text-xs mt-1.5 leading-snug ${
                    isCurrent ? 'text-slate-300' : 'text-slate-600'
                  }`}
                >
                  {STAGE_DESCRIPTIONS[s].detail}
                </p>
              </div>
            );
          })}
        </div>

        {stageMessage && (
          <div className="text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
            {stageMessage}
          </div>
        )}
      </section>

      {/* 02. Domain-Separated Merkle Root & Ed25519 Signed Audit Log */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 lg:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              02. Ed25519 Audit Ledger &amp; Merkle Rollup
            </h2>
            <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
              <span>Current 64-char Merkle Root:</span>
              <code className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded text-slate-900 break-all">
                {merkleRoot}
              </code>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              type="text"
              value={customEventName}
              onChange={(e) => setCustomEventName(e.target.value)}
              aria-label="Custom audit event type"
              placeholder="EVENT_TYPE"
              className="px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg w-44 focus:outline-2 focus:outline-blue-600"
            />
            <button
              type="button"
              disabled={signingBusy}
              onClick={handleLogEvent}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {signingBusy ? 'Signing...' : 'Sign & Append Entry'}
            </button>
          </div>
        </div>

        {proofResult && (
          <div
            data-testid="attestation-proof-banner"
            className={`p-3 rounded-lg border text-xs flex flex-wrap items-center gap-2 ${
              proofResult.merkleValid && (!proofResult.hasSpkiKey || proofResult.ed25519Valid)
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Entry #{proofResult.sequence} Merkle inclusion proof ({proofResult.steps} sibling
              hashes): <strong>{proofResult.merkleValid ? 'VERIFIED' : 'INVALID'}</strong> ·
              Offline Ed25519 signature:{' '}
              <strong>
                {proofResult.hasSpkiKey
                  ? proofResult.ed25519Valid
                    ? 'VERIFIED'
                    : 'INVALID'
                  : 'OFFLINE DIGEST'}
              </strong>
            </span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="text-xs text-slate-500 border-b border-slate-200">
                <th className="py-2.5 pr-3 font-semibold">Seq</th>
                <th className="py-2.5 pr-3 font-semibold">Event</th>
                <th className="py-2.5 pr-3 font-semibold">Leaf Hash (0x00)</th>
                <th className="py-2.5 pr-3 font-semibold">Ed25519 Signature</th>
                <th className="py-2.5 font-semibold text-right">Inclusion Proof</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {auditEntries.map((entry, idx) => (
                <tr key={entry.sequence} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-3 font-mono tabular-nums text-slate-500">
                    #{String(entry.sequence).padStart(2, '0')}
                  </td>
                  <td className="py-3 pr-3">
                    <div className="font-mono font-medium text-slate-900">{entry.eventType}</div>
                    <div className="text-slate-500 font-mono truncate max-w-xs">
                      {entry.canonicalJcs}
                    </div>
                  </td>
                  <td className="py-3 pr-3 font-mono text-slate-700">
                    {entry.leafHash.slice(0, 18)}...
                  </td>
                  <td className="py-3 pr-3 font-mono text-slate-700">
                    <span className="inline-flex items-center gap-1">
                      <Key className="w-3 h-3 text-slate-400" />
                      {entry.signatureHex.slice(0, 16)}...
                    </span>
                  </td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleVerifyInclusion(idx, entry)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Verify Proof
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 03. Zero-Copy SPSC Ring Buffer & Isolate Recovery */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 lg:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              03. Zero-Copy SPSC Ring Buffer &amp; Self-Healing Isolate Pool
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Native heap Pointer.asTypedList() shared memory view and OOM worker respawn
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStreamPrompt}
              disabled={streamingBusy || telemetry.state !== 'Ready'}
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {streamingBusy ? 'Streaming FFI...' : 'Stream Offline Prompt'}
            </button>
            <button
              type="button"
              onClick={handleProduceToken}
              className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Push Native Token
            </button>
            <button
              type="button"
              onClick={handleConsumeToken}
              className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200"
            >
              Consume Frame
            </button>
            <button
              type="button"
              onClick={handleSimulateOomCrash}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Simulate Isolate OOM
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
          {telemetry.ring.slots.map((slot, i) => {
            const isWrite = i === telemetry.ring.writePtr;
            const isRead = i === telemetry.ring.readPtr;
            return (
              <div
                key={i}
                className={`p-3 rounded-lg border text-center font-mono text-xs ${
                  slot
                    ? 'bg-blue-50 border-blue-200 text-slate-900'
                    : 'bg-slate-50 border-slate-200 text-slate-400'
                }`}
              >
                <div className="text-[11px] text-slate-400">[{i}]</div>
                <div className="font-semibold my-1 truncate">{slot || 'empty'}</div>
                <div className="text-[11px] text-slate-600">
                  {isWrite && isRead
                    ? 'R/W'
                    : isWrite
                      ? 'WritePtr'
                      : isRead
                        ? 'ReadPtr'
                        : '—'}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs text-slate-600 font-mono">
          <span>
            FFI Lib: {telemetry.ffiDescriptor.libraryName} (ABI {telemetry.ffiDescriptor.abiVersion}) · Symbols: {telemetry.ffiDescriptor.symbols.join(', ')}
          </span>
          {streamedOutput.length > 0 && (
            <span data-testid="ffi-streamed-tokens" className="text-blue-700 font-semibold">
              Streamed: {streamedOutput.join(' ')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-slate-500" />
              Worker Isolate #{telemetry.isolateId}: {telemetry.state}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-slate-500" />
              WriteIdx={telemetry.ring.writePtr} · ReadIdx={telemetry.ring.readPtr} · Occupancy={telemetry.ring.used}/{telemetry.ring.capacity}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-slate-500">
            <Lock className="w-3.5 h-3.5" />
            NativeFinalizer {telemetry.finalizerAttached ? 'attached' : 'detached'} (OOM recoveries: {telemetry.oomRecoveries})
          </span>
        </div>
      </section>
    </div>
  );
}
