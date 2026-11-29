import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  AttestationKeyRing,
  AttestationReplayGuard,
  Ed25519AttestationVerifier,
  MAX_JCS_DEPTH,
  buildMerkleTree,
  canonicalizeJson,
  extractMerkleProof,
  parseJsonStrictNoDuplicates,
  verifyMerkleInclusion,
} from '../src/domain/attestation';
import { validateGenUIPayload, validateSafeUri } from '../src/domain/genUiCatalog';
import {
  scrubSecrets,
  validateByokKeyFormat,
} from '../src/lib/byokVault';
import { CircuitBreaker, GeminiBridgeClient, GeminiBridgeError } from '../src/domain/geminiBridgeClient';
import { BrowserLocalStorageAdapter, InMemoryStorageAdapter } from '../src/domain/storyEngine';
import { LocalLLMServiceImpl } from '../src/domain/localLlmService';

const execFileAsync = promisify(execFile);

interface ChaosReportEntry {
  scenario: string;
  expectedBoundary: string;
  observedResult: string;
  passed: boolean;
}

function parseCliArgs(argv: string[]) {
  let seed = 42;
  let timeoutMs = 8000;
  let maxCases = 120;
  for (const arg of argv) {
    if (arg.startsWith('--seed=')) seed = Math.max(1, Number(arg.split('=')[1]) || 42);
    else if (arg.startsWith('--timeout-ms=')) timeoutMs = Math.max(1000, Number(arg.split('=')[1]) || 8000);
    else if (arg.startsWith('--max-cases=')) maxCases = Math.max(10, Math.min(2000, Number(arg.split('=')[1]) || 120));
  }
  return { seed, timeoutMs, maxCases };
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

async function runChaos() {
  const { seed, timeoutMs, maxCases } = parseCliArgs(process.argv.slice(2));
  const rand = makeRng(seed);
  const reports: ChaosReportEntry[] = [];
  const deadline = Date.now() + timeoutMs;

  const record = (scenario: string, expectedBoundary: string, observedResult: string, passed: boolean) => {
    reports.push({ scenario, expectedBoundary, observedResult, passed });
  };

  // 1. Seeded JCS & Merkle Fuzzing (bounded by maxCases)
  const fuzzRounds = Math.min(maxCases, 60);
  let jcsFuzzOk = true;
  let jcsDetail = '';
  for (let i = 0; i < fuzzRounds; i++) {
    const objA = {
      z: -0,
      [`k_${Math.floor(rand() * 100)}`]: rand() > 0.5 ? 'e\u0301' : '\ue000',
      inner: [Math.floor(rand() * 1000), true, null],
    };
    const keys = Object.keys(objA).sort(() => rand() - 0.5);
    const objB = Object.fromEntries(keys.map((k) => [k, (objA as Record<string, unknown>)[k]]));
    const a = canonicalizeJson(objA);
    const b = canonicalizeJson(objB);
    if (a !== b) {
      jcsFuzzOk = false;
      jcsDetail = `Drift on round ${i}`;
      break;
    }
    const tree = await buildMerkleTree([a, '{"seq":2}', '{"seq":3}']);
    const proof = extractMerkleProof(tree.levels, 0);
    if (await verifyMerkleInclusion(`${b}!`, proof, tree.root)) {
      jcsFuzzOk = false;
      jcsDetail = `Tampered leaf accepted on round ${i}`;
      break;
    }
  }
  record(
    `jcs_merkle_fuzz_seed_${seed}`,
    'Fail-closed on leaf bit-flip; zero drift across key permutations',
    jcsFuzzOk ? `All ${fuzzRounds} seeded rounds deterministic & tamper-rejected` : jcsDetail,
    jcsFuzzOk,
  );

  // 2. Duplicate Keys & Excessive Nesting Depth
  let dupRejected = false;
  try {
    parseJsonStrictNoDuplicates('{"role":"user","role":"admin"}');
  } catch {
    dupRejected = true;
  }
  let deepRejected = false;
  try {
    let cur: Record<string, unknown> = {};
    const top = cur;
    for (let d = 0; d <= MAX_JCS_DEPTH + 2; d++) {
      const next: Record<string, unknown> = {};
      cur.c = next;
      cur = next;
    }
    canonicalizeJson(top);
  } catch {
    deepRejected = true;
  }
  record(
    'jcs_duplicate_and_depth_guard',
    'Reject duplicate JSON keys and nesting > MAX_JCS_DEPTH',
    `dupRejected=${dupRejected}, deepRejected=${deepRejected}`,
    dupRejected && deepRejected,
  );

  // 3. Ed25519 Replay, Clock Skew, and Revoked Key Rotation
  const verifier = new Ed25519AttestationVerifier();
  const k1 = crypto.generateKeyPairSync('ed25519');
  const k2 = crypto.generateKeyPairSync('ed25519');
  const k1Pub = k1.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
  const k2Pub = k2.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
  const ring = new AttestationKeyRing();
  ring.registerKey('k1', k1Pub);
  const guard = new AttestationReplayGuard(300_000, 50);
  const digest = crypto.createHash('sha256').update('chaos-payload').digest('hex');
  const now = 1_760_000_000_000;
  const msg = `${digest}:chaos-nonce-1:${now}`;
  const sig = crypto.sign(null, Buffer.from(msg, 'utf8'), k1.privateKey).toString('hex');

  const firstOk = await verifier.verifyAttestation({
    payloadHashHex: digest,
    signedMessage: msg,
    signatureHex: sig,
    spkiPublicKeyHex: k1Pub,
    keyId: 'k1',
    keyRing: ring,
    replayGuard: guard,
    nowMs: now,
  });
  const replayBlocked = !(await verifier.verifyAttestation({
    payloadHashHex: digest,
    signedMessage: msg,
    signatureHex: sig,
    spkiPublicKeyHex: k1Pub,
    keyId: 'k1',
    keyRing: ring,
    replayGuard: guard,
    nowMs: now + 50,
  }));
  ring.rotateKey('k1', 'k2', k2Pub);
  ring.revokeKey('k1');
  const msg2 = `${digest}:chaos-nonce-2:${now + 100}`;
  const sigOld = crypto.sign(null, Buffer.from(msg2, 'utf8'), k1.privateKey).toString('hex');
  const revokedBlocked = !(await verifier.verifyAttestation({
    payloadHashHex: digest,
    signedMessage: msg2,
    signatureHex: sigOld,
    spkiPublicKeyHex: k1Pub,
    keyId: 'k1',
    keyRing: ring,
    replayGuard: guard,
    nowMs: now + 100,
  }));
  record(
    'ed25519_replay_and_revocation',
    'Accept valid nonce once, reject replay & revoked keyId fail-closed',
    `firstOk=${firstOk}, replayBlocked=${replayBlocked}, revokedBlocked=${revokedBlocked}`,
    firstOk && replayBlocked && revokedBlocked,
  );

  // 4. Adversarial GenUI & URI Safety Matrix
  const uriPayloads = [
    'javascript:alert(1)',
    'java%73cript:alert(1)',
    'java%2573cript:alert(1)',
    'http://169.254.169.254/latest/meta-data/',
    'http://127.0.0.1:3000/api/health',
    'https://user:pass@mercurysi.example/docs',
    'file:///etc/passwd',
  ];
  const allUrisBlocked = uriPayloads.every((u) => !validateSafeUri(u).safe);
  const genUiRes = validateGenUIPayload([
    { type: 'ScriptWidget', html: '<img onerror=alert(1)>' },
    {
      type: 'EvidenceSpotlight',
      clueTitle: 'Safe <script>Title',
      cryptographicNote: 'Check link',
      referenceUrl: 'http://169.254.169.254/latest/meta-data/',
    },
  ]);
  record(
    'genui_and_uri_ssrf_xss_boundary',
    'Reject all SSRF/XSS/userinfo URIs & unknown components',
    `allUrisBlocked=${allUrisBlocked}, trusted=${genUiRes.widgets.length}, rejected=${genUiRes.rejectedCount}`,
    allUrisBlocked && genUiRes.widgets.length === 0 && genUiRes.rejectedCount === 2,
  );

  // 5. BYOK Secret Isolation & Bridge Resilience
  const canaryGemini = 'AIzaSyChaosSecretCanary9988776655';
  const canaryOpen = 'sk-or-chaos-secret-canary-44332211';
  const scrubbedText = scrubSecrets(
    `Fail url https://x.dev?key=${canaryGemini} Authorization: Bearer ${canaryOpen}`,
    [canaryGemini, canaryOpen],
  );
  const noSecretLeak =
    !scrubbedText.includes(canaryGemini) &&
    !scrubbedText.includes(canaryOpen) &&
    !validateByokKeyFormat('AIza bad\nkey').valid;

  const breaker = new CircuitBreaker(2, 10_000, () => 5000);
  const errClient = new GeminiBridgeClient({
    circuitBreaker: breaker,
    maxRetries: 0,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: `Leaked ${canaryGemini}` }), { status: 401 }),
  });
  let authFailedScrubbed = false;
  try {
    await errClient.reasonAudit({ mode: 'fast', prompt: 'test' });
  } catch (e) {
    authFailedScrubbed =
      e instanceof GeminiBridgeError && e.status === 401 && !e.message.includes(canaryGemini);
  }
  record(
    'byok_secret_isolation_and_auth_fail_closed',
    'Block malformed BYOK keys and zero credential leaks in client errors',
    `noSecretLeak=${noSecretLeak}, authFailedScrubbed=${authFailedScrubbed}`,
    noSecretLeak && authFailedScrubbed,
  );

  // 6. Storage Corruption Recovery, Atomic Transaction Rollback & LocalLLM Bounds
  const memMap = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => memMap.get(k) ?? null,
    setItem: (k: string, v: string) => memMap.set(k, v),
    removeItem: (k: string) => memMap.delete(k),
  };
  memMap.set('storycore_sqlite_v1_history', 'CORRUPTED{{{');
  const storage = new BrowserLocalStorageAdapter();
  const health = storage.repairCorruptedStore();
  let rollbackOk = false;
  try {
    storage.runAtomicTransaction(() => {
      storage.unlockClue('case_c', 'clue_1', 100);
      throw new Error('Abort write');
    });
  } catch {
    rollbackOk = storage.getUnlockedClueIds('case_c').length === 0;
  }
  const llm = new LocalLLMServiceImpl(8, 'rust_cdylib');
  let traversalBlocked = false;
  try {
    await llm.loadModel('/models/../../etc/shadow');
  } catch {
    traversalBlocked = true;
  }
  record(
    'storage_corruption_rollback_and_ffi_bounds',
    'Quarantine corrupted JSON, roll back aborted tx, block FFI path traversal',
    `health=${health.status}, rollbackOk=${rollbackOk}, traversalBlocked=${traversalBlocked}`,
    health.status === 'recovered_corruption' && rollbackOk && traversalBlocked,
  );

  // 7. Python Cross-Runtime Parity & WAL Contention Tests (subprocess with bounded timeout)
  const remainingMs = Math.max(1500, deadline - Date.now());
  let pyOk = false;
  let pyMsg = '';
  try {
    const pyParity = await execFileAsync('python3', ['tests/test_parity.py'], { timeout: remainingMs });
    const pyHardening = await execFileAsync('python3', ['tests/test_python_hardening.py'], {
      timeout: remainingMs,
    });
    pyOk =
      pyParity.stdout.includes('ALL PARITY & CRYPTO CHECKS PASSED') &&
      pyHardening.stdout.includes('PYTHON HARDENING & WAL CHAOS TESTS PASSED');
    pyMsg = 'Python parity & SQLite WAL contention suites passed';
  } catch (err) {
    pyMsg = err instanceof Error ? err.message : String(err);
  }
  record(
    'python_cross_runtime_parity_and_sqlite_wal',
    'Exact JCS/Merkle/URI parity + SQLite WAL atomic rollback pass',
    pyMsg,
    pyOk,
  );

  // 8. Dart/Flutter Artifact & Parity Presence Check
  const dartFiles = [
    'lib/domain/attestation.dart',
    'lib/domain/gen_ui_catalog.dart',
    'lib/domain/ed25519_verifier.dart',
    'lib/domain/mercurysi_brain.dart',
    'lib/ui/widgets/liquid_glass.dart',
    'test/parity_test.dart',
  ];
  const allDartPresent = dartFiles.every((rel) => fs.existsSync(path.resolve(process.cwd(), rel)));
  record(
    'flutter_dart_parity_artifacts',
    'Dart crypto, GenUI URI guard, Solid fallback, and parity test suite present',
    allDartPresent ? 'All 6 Dart parity & hardening files verified present' : 'Missing Dart parity files',
    allDartPresent,
  );

  // Print deterministic human-readable chaos summary
  console.log(`\n=== StoryCore / Mercurysi Chaos Runner (seed=${seed}, timeoutMs=${timeoutMs}, maxCases=${maxCases}) ===`);
  console.log('Scenario | Expected Boundary | Observed Result | Status');
  console.log('---|---|---|---|');
  for (const r of reports) {
    console.log(`${r.scenario} | ${r.expectedBoundary} | ${r.observedResult} | ${r.passed ? 'PASS' : 'FAIL'}`);
  }

  const failed = reports.filter((r) => !r.passed);
  if (failed.length > 0) {
    console.error(`\nCHAOS RUNNER FAILED (${failed.length}/${reports.length} failed scenarios).`);
    process.exit(1);
  }
  console.log(`\nALL ${reports.length} CHAOS SCENARIOS PASSED FAIL-CLOSED.`);
}

runChaos().catch((err) => {
  console.error('Chaos runner fatal error:', err);
  process.exit(1);
});
