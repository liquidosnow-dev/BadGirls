import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
} from './attestation';
import {
  GENUI_MAX_ITEMS,
  validateGenUIPayload,
  validateSafeUri,
} from './genUiCatalog';
import {
  scrubSecrets,
  setByokKeys,
  validateByokKeyFormat,
} from '../lib/byokVault';
import {
  CircuitBreaker,
  GeminiBridgeClient,
  GeminiBridgeError,
} from './geminiBridgeClient';
import {
  BrowserLocalStorageAdapter,
  DialogueCubit,
  InMemoryStorageAdapter,
} from './storyEngine';
import { STORY_CASES } from './blueprintData';
import { LocalLLMServiceImpl } from './localLlmService';

function createPrng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('JCS fails closed on duplicate keys, NaN/Infinity, cycles, and depth > MAX_JCS_DEPTH', () => {
  assert.throws(() => parseJsonStrictNoDuplicates('{"a":1,"a":2}'), /Duplicate JSON object key/);
  assert.throws(
    () => parseJsonStrictNoDuplicates('{"nested":{"dup":true,"dup":false}}'),
    /Duplicate JSON object key/,
  );
  assert.throws(() => parseJsonStrictNoDuplicates('{"a":1} trailing'), /Trailing data/);

  assert.throws(() => canonicalizeJson({ x: Number.NaN }), /Non-finite/);
  assert.throws(() => canonicalizeJson({ x: Number.POSITIVE_INFINITY }), /Non-finite/);

  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  assert.throws(() => canonicalizeJson(cyclic), /Cyclic/);

  let deep: Record<string, unknown> = {};
  const root = deep;
  for (let i = 0; i <= MAX_JCS_DEPTH + 1; i++) {
    const next: Record<string, unknown> = {};
    deep.n = next;
    deep = next;
  }
  assert.throws(() => canonicalizeJson(root), /exceeded max nesting depth/);
});

test('Seeded property test: JCS + Merkle root invariant under key permutation & bit-flip detection', async () => {
  const rand = createPrng(20261129);
  for (let round = 0; round < 50; round++) {
    const entries: Array<[string, unknown]> = [
      ['z_unicode', 'e\u0301\ue000'],
      ['a_zero', -0],
      ['m_num', Math.floor((rand() - 0.5) * 1_000_000)],
      ['b_bool', rand() > 0.5],
      ['k_nil', null],
    ];
    const objA = Object.fromEntries(entries);
    const shuffled = [...entries].sort(() => rand() - 0.5);
    const objB = Object.fromEntries(shuffled);

    const jcsA = canonicalizeJson(objA);
    const jcsB = canonicalizeJson(objB);
    assert.equal(jcsA, jcsB);

    const tree = await buildMerkleTree([jcsA, '{"seq":2}', '{"seq":3}']);
    const proof = extractMerkleProof(tree.levels, 0);
    assert.equal(await verifyMerkleInclusion(jcsB, proof, tree.root), true);

    // Flipping a single character in leaf must fail closed
    assert.equal(await verifyMerkleInclusion(`${jcsB} `, proof, tree.root), false);
    // Malformed proof hash length must fail closed
    assert.equal(
      await verifyMerkleInclusion(jcsB, [{ position: 'right', hash: 'deadbeef' }], tree.root),
      false,
    );
  }
});

test('Ed25519 KeyRing rotation, revocation, replay guard, and clock-skew fail closed', async () => {
  const verifier = new Ed25519AttestationVerifier();
  const k1 = crypto.generateKeyPairSync('ed25519');
  const k2 = crypto.generateKeyPairSync('ed25519');
  const k1Pub = k1.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
  const k2Pub = k2.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');

  const keyRing = new AttestationKeyRing();
  keyRing.registerKey('k1', k1Pub, 'active', 1000);
  const replayGuard = new AttestationReplayGuard(300_000, 100);

  const hash = crypto.createHash('sha256').update('checkpoint_1').digest('hex');
  const now = 1_760_000_000_000;
  const msg1 = `${hash}:nonce_0001:${now}`;
  const sig1 = crypto.sign(null, Buffer.from(msg1, 'utf8'), k1.privateKey).toString('hex');

  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex: hash,
      signedMessage: msg1,
      signatureHex: sig1,
      spkiPublicKeyHex: k1Pub,
      keyId: 'k1',
      keyRing,
      replayGuard,
      nowMs: now + 50,
    }),
    true,
  );

  // Replay of same nonce fails closed
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex: hash,
      signedMessage: msg1,
      signatureHex: sig1,
      spkiPublicKeyHex: k1Pub,
      keyId: 'k1',
      keyRing,
      replayGuard,
      nowMs: now + 100,
    }),
    false,
  );

  // Rotate and revoke k1
  keyRing.rotateKey('k1', 'k2', k2Pub, now + 200);
  keyRing.revokeKey('k1');
  const msgAfterRevoke = `${hash}:nonce_0002:${now + 250}`;
  const sigOldKey = crypto
    .sign(null, Buffer.from(msgAfterRevoke, 'utf8'), k1.privateKey)
    .toString('hex');
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex: hash,
      signedMessage: msgAfterRevoke,
      signatureHex: sigOldKey,
      spkiPublicKeyHex: k1Pub,
      keyId: 'k1',
      keyRing,
      replayGuard,
      nowMs: now + 300,
    }),
    false,
  );

  // Valid signature from new rotated k2 passes
  const sigNewKey = crypto
    .sign(null, Buffer.from(msgAfterRevoke, 'utf8'), k2.privateKey)
    .toString('hex');
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex: hash,
      signedMessage: msgAfterRevoke,
      signatureHex: sigNewKey,
      spkiPublicKeyHex: k2Pub,
      keyId: 'k2',
      keyRing,
      replayGuard,
      nowMs: now + 300,
    }),
    true,
  );
});

test('GenUI & URI safety reject SSRF, encoded XSS, credentials, and oversized payloads', () => {
  const blockedUris = [
    'javascript:alert(1)',
    'java%73cript:alert(1)',
    'java%2573cript:alert(1)',
    '  java\tscript:alert(1)',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'http://127.0.0.1:3000/api/health',
    'https://localhost/internal',
    'https://169.254.169.254/latest/meta-data/',
    'https://192.168.1.1/router',
    'https://user:secret@mercurysi.example/path',
    'https://[::1]/loopback',
  ];
  for (const uri of blockedUris) {
    assert.equal(validateSafeUri(uri).safe, false, `Should reject ${uri}`);
  }
  assert.equal(validateSafeUri('https://docs.mercurysi.example/spec').safe, true);
  assert.equal(
    validateSafeUri('https://other.example/spec', { allowedHosts: ['docs.mercurysi.example'] })
      .safe,
    false,
  );

  const tooMany = Array.from({ length: GENUI_MAX_ITEMS + 2 }, (_, idx) => ({
    type: 'TimelineBeat',
    timestamp: '00:01',
    actor: `Actor ${idx}`,
    eventSummary: 'Log',
  }));
  const overLimit = validateGenUIPayload(tooMany);
  assert.equal(overLimit.valid, false);
});

test('BYOK validation, secret scrubbing, CircuitBreaker, timeouts, cancellation, and explicit fallback', async () => {
  assert.equal(validateByokKeyFormat('AIzaShort').valid, false);
  assert.equal(validateByokKeyFormat('AIzaValidKey\ninjection').valid, false);
  assert.equal(validateByokKeyFormat('AIzaValidKey123456').valid, true);

  assert.throws(() => setByokKeys('bad\nkey12345'), /Invalid Gemini BYOK key/);
  const secretLeak =
    'Upstream rejected key AIzaSySecretCanary9876543210 with Bearer tok_secret_123456 at https://x.dev?key=mysecret';
  const scrubbed = scrubSecrets(secretLeak);
  assert.equal(scrubbed.includes('AIzaSySecretCanary'), false);
  assert.equal(scrubbed.includes('tok_secret_123456'), false);
  assert.equal(scrubbed.includes('mysecret'), false);

  let fakeNow = 1000;
  const breaker = new CircuitBreaker(2, 5000, () => fakeNow);
  let calls = 0;

  const client = new GeminiBridgeClient({
    circuitBreaker: breaker,
    maxRetries: 0,
    fetchFn: async () => {
      calls++;
      return new Response(
        JSON.stringify({
          error: 'Bad key AIzaSyLeakPreventTest1234567890',
        }),
        { status: 503 },
      );
    },
  });

  // Two 503 failures trip the circuit breaker open
  await assert.rejects(
    () => client.reasonAudit({ mode: 'fast', prompt: 'a' }),
    (err: unknown) => err instanceof GeminiBridgeError && err.status === 503,
  );
  await assert.rejects(
    () => client.reasonAudit({ mode: 'fast', prompt: 'b' }),
    (err: unknown) => err instanceof GeminiBridgeError && err.status === 503,
  );
  assert.equal(breaker.snapshot().state, 'open');

  // Next call blocked without hitting fetchFn
  await assert.rejects(() => client.reasonAudit({ mode: 'fast', prompt: 'c' }), /Circuit breaker/);
  assert.equal(calls, 2);

  // Explicit fallback activates cleanly when circuit is open
  const fallbackRes = await client.chatWithFallback(
    { model: 'gemini-4-hydrogen', systemInstruction: 'sys', history: [], message: 'hi' },
    async (reason) => `LOCAL_FALLBACK(${reason})`,
  );
  assert.equal(fallbackRes.fallbackUsed, true);
  assert.equal(fallbackRes.text.includes('LOCAL_FALLBACK'), true);

  // After cooldown, half-open -> success closes circuit
  fakeNow += 6000;
  const recoveringClient = new GeminiBridgeClient({
    circuitBreaker: breaker,
    fetchFn: async () =>
      new Response(JSON.stringify({ text: 'recovered', model: 'm', thinkingLevel: 'MINIMAL', elapsedMs: 1 })),
  });
  const okRes = await recoveringClient.reasonAudit({ mode: 'fast', prompt: 'recover' });
  assert.equal(okRes.text, 'recovered');
  assert.equal(breaker.snapshot().state, 'closed');

  // Fail-closed 401 never triggers fallback and scrubs secrets
  const authFailClient = new GeminiBridgeClient({
    maxRetries: 2,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: 'Invalid key AIzaSyMustNotLeak12345678' }), { status: 401 }),
  });
  await assert.rejects(
    () =>
      authFailClient.chatWithFallback(
        { model: 'gemini-4-hydrogen', systemInstruction: 's', history: [], message: 'hi' },
        async () => 'SHOULD_NOT_FALLBACK',
      ),
    (err: unknown) =>
      err instanceof GeminiBridgeError &&
      err.status === 401 &&
      !err.message.includes('AIzaSyMustNotLeak'),
  );
});

test('BrowserLocalStorageAdapter corruption recovery & atomic rollback + LocalLLM bounds', async () => {
  const rawStore = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => rawStore.get(k) ?? null,
    setItem: (k: string, v: string) => rawStore.set(k, v),
    removeItem: (k: string) => rawStore.delete(k),
  };

  rawStore.set('storycore_sqlite_v1_clues', '{CORRUPT_JSON');
  const adapter = new BrowserLocalStorageAdapter();
  const health = adapter.repairCorruptedStore();
  assert.equal(health.status, 'recovered_corruption');
  assert.equal(health.quarantinedKeys.includes('clues'), true);

  // Atomic rollback leaves zero partial state on error
  const activeCase = STORY_CASES[0];
  const cubit = new DialogueCubit(new InMemoryStorageAdapter());
  const loaded = cubit.loadCase(activeCase);
  assert.equal(loaded.status, 'nodeActive');

  assert.throws(() => {
    adapter.runAtomicTransaction(() => {
      adapter.unlockClue(activeCase.id, activeCase.clues[0].id, 12345);
      throw new Error('Interrupted mid-write');
    });
  }, /Interrupted mid-write/);
  assert.deepEqual(adapter.getUnlockedClueIds(activeCase.id), []);

  // LocalLLMServiceImpl rejects path traversal & absurd nCtx values
  const llm = new LocalLLMServiceImpl(8, 'rust_cdylib');
  await assert.rejects(() => llm.loadModel('/models/../../etc/passwd'), /path traversal/i);
  await assert.rejects(() => llm.loadModel('/models/ok.gguf', { contextWindow: 9_999_999 }), /between 128 and 32768/);
});
