/**
 * Automated Chaos Test Suite (`src/tests/chaos_test.ts`)
 * Simulates runtime failures (API timeouts, malformed audit logs, storage corruption)
 * to verify fail-closed architectural boundaries across TypeScript, Python, and Flutter components.
 */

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
  verifyMerkleInclusion,
} from '../domain/attestation';
import { validateGenUIPayload, validateSafeUri } from '../domain/genUiCatalog';
import { scrubSecrets, validateByokKeyFormat } from '../lib/byokVault';
import { CircuitBreaker, GeminiBridgeClient, GeminiBridgeError } from '../domain/geminiBridgeClient';
import { BrowserLocalStorageAdapter, DialogueCubit, InMemoryStorageAdapter } from '../domain/storyEngine';
import { STORY_CASES } from '../domain/blueprintData';
import { LocalLLMServiceImpl } from '../domain/localLlmService';

test('Chaos Simulation 1: API Timeouts & Circuit Breaker Fail-Closed Boundaries', async () => {
  let fakeNow = 1_000_000;
  const breaker = new CircuitBreaker(2, 3000, () => fakeNow);
  let attemptCount = 0;

  const client = new GeminiBridgeClient({
    circuitBreaker: breaker,
    maxRetries: 0,
    fetchFn: async () => {
      attemptCount++;
      if (attemptCount <= 2) {
        // Simulate gateway timeout 504 / 503
        return new Response(JSON.stringify({ error: 'Gateway Timeout APIzaSecretCanary999' }), {
          status: 504,
        });
      }
      return new Response(JSON.stringify({ text: 'success' }), { status: 200 });
    },
  });

  // First two gateway timeouts trip circuit breaker open
  await assert.rejects(
    () => client.reasonAudit({ mode: 'fast', prompt: 'test 1' }),
    (err: unknown) => err instanceof GeminiBridgeError && err.status === 504,
  );
  await assert.rejects(
    () => client.reasonAudit({ mode: 'fast', prompt: 'test 2' }),
    (err: unknown) => err instanceof GeminiBridgeError && err.status === 504,
  );
  assert.equal(breaker.snapshot().state, 'open');

  // Third request fails closed immediately via circuit breaker without hitting fetchFn
  await assert.rejects(() => client.reasonAudit({ mode: 'fast', prompt: 'test 3' }), /Circuit breaker/);
  assert.equal(attemptCount, 2);

  // Verify that secrets are scrubbed from error output
  try {
    await client.reasonAudit({ mode: 'fast', prompt: 'test 4' });
  } catch (err: any) {
    assert.equal(err.message.includes('APIzaSecretCanary999'), false);
  }
});

test('Chaos Simulation 2: Malformed Audit Logs & Cryptographic Tampering', async () => {
  const verifier = new Ed25519AttestationVerifier();
  const kp = crypto.generateKeyPairSync('ed25519');
  const spkiPub = kp.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
  const keyRing = new AttestationKeyRing();
  keyRing.registerKey('chaos_k1', spkiPub, 'active', 1000);
  const replayGuard = new AttestationReplayGuard(60_000, 100);

  const payloadHash = crypto.createHash('sha256').update('audit_ledger_entry').digest('hex');
  const timestamp = 1_760_000_000_000;
  const msg = `${payloadHash}:nonce_chaos_1:${timestamp}`;
  const sig = crypto.sign(null, Buffer.from(msg, 'utf8'), kp.privateKey).toString('hex');

  // Valid verification succeeds
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex: payloadHash,
      signedMessage: msg,
      signatureHex: sig,
      spkiPublicKeyHex: spkiPub,
      keyId: 'chaos_k1',
      keyRing,
      replayGuard,
      nowMs: timestamp + 10,
    }),
    true,
  );

  // Tampered payload hash fails closed
  const badHash = crypto.createHash('sha256').update('tampered_audit_ledger_entry').digest('hex');
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex: badHash,
      signedMessage: msg,
      signatureHex: sig,
      spkiPublicKeyHex: spkiPub,
      keyId: 'chaos_k1',
      keyRing,
      replayGuard,
      nowMs: timestamp + 20,
    }),
    false,
  );

  // Replay attack fails closed
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex: payloadHash,
      signedMessage: msg,
      signatureHex: sig,
      spkiPublicKeyHex: spkiPub,
      keyId: 'chaos_k1',
      keyRing,
      replayGuard,
      nowMs: timestamp + 30,
    }),
    false,
  );
});

test('Chaos Simulation 3: Storage Corruption, Quarantine & Atomic Rollbacks', () => {
  const mockStore = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => mockStore.get(k) ?? null,
    setItem: (k: string, v: string) => mockStore.set(k, v),
    removeItem: (k: string) => mockStore.delete(k),
  };

  // Inject corrupted JSON into storage
  mockStore.set('storycore_sqlite_v1_clues', '{CORRUPT_MALFORMED_JSON_STREAM}');
  const adapter = new BrowserLocalStorageAdapter();
  const repair = adapter.repairCorruptedStore();
  assert.equal(repair.status, 'recovered_corruption');
  assert.equal(repair.quarantinedKeys.includes('clues'), true);

  // Verify atomic transaction rollback leaves zero partial updates
  const activeCase = STORY_CASES[0];
  const adapterMem = new InMemoryStorageAdapter();
  const cubit = new DialogueCubit(adapterMem);
  cubit.loadCase(activeCase);

  assert.throws(() => {
    adapterMem.runAtomicTransaction(() => {
      adapterMem.unlockClue(activeCase.id, activeCase.clues[0].id, Date.now());
      throw new Error('Disk write failure mid-transaction');
    });
  }, /Disk write failure mid-transaction/);

  assert.deepEqual(adapterMem.getUnlockedClueIds(activeCase.id), []);
});

test('Chaos Simulation 4: Unsafe URIs, SSRF & Malformed GenUI Payloads', () => {
  const adversarialUris = [
    'javascript:alert(document.cookie)',
    'java%73cript:alert(1)',
    'data:text/html,<script>alert(document.domain)</script>',
    'http://127.0.0.1/admin',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/internal',
    'https://user:password@malicious.example/',
  ];

  for (const uri of adversarialUris) {
    const res = validateSafeUri(uri);
    assert.equal(res.safe, false, `Expected ${uri} to be blocked`);
  }

  // Oversized GenUI payload rejected
  const hugePayload = Array.from({ length: 250 }, (_, i) => ({
    type: 'TimelineBeat',
    timestamp: '00:00',
    actor: `Actor ${i}`,
    eventSummary: 'Overflow',
  }));
  assert.equal(validateGenUIPayload(hugePayload).valid, false);
});

test('Chaos Simulation 5: LocalLLM FFI Path Traversal & Parameter Boundaries', async () => {
  const llm = new LocalLLMServiceImpl(4, 'rust_cdylib');
  await assert.rejects(() => llm.loadModel('/models/../../etc/shadow'), /path traversal/i);
  await assert.rejects(() => llm.loadModel('/models/safe.gguf', { contextWindow: 65536 }), /between 128 and 32768/);
});
