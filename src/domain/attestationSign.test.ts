import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import {
  auditStageForAttestation,
  requestAttestationSignature,
  validateSignResponse,
  type AttestationSignRequest,
} from './attestationSign';

const request: AttestationSignRequest = {
  payloadHash: 'a'.repeat(64),
  nonce: '6f1c7a1e-2f5b-4e0a-9d63-8f6f6c0b7b11',
  timestampMs: 1_765_000_000_000,
};

function makeSignedResponse(overrides: Record<string, unknown> = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const signedMessage = `${request.payloadHash}:${request.nonce}:${request.timestampMs}`;
  return {
    keyId: 'primary_v1',
    signatureHex: sign(null, Buffer.from(signedMessage, 'utf8'), privateKey).toString('hex'),
    publicKeyHex: publicKey.export({ type: 'spki', format: 'der' }).toString('hex'),
    signedMessage,
    algorithm: 'Ed25519',
    ...overrides,
  };
}

function fakeFetch(handler: () => Promise<Response>): typeof fetch {
  return handler as unknown as typeof fetch;
}

test('a valid Ed25519 sign response is accepted and returns the signed fields', async () => {
  const response = makeSignedResponse();
  const result = await validateSignResponse(response, request);
  assert.deepEqual(result, {
    signatureHex: response.signatureHex,
    publicKeyHex: response.publicKeyHex,
    signedMessage: response.signedMessage,
  });
});

test('sign responses with bad format, wrong message, wrong key, or bad signature are rejected', async () => {
  const otherPublicKeyHex = generateKeyPairSync('ed25519')
    .publicKey.export({ type: 'spki', format: 'der' })
    .toString('hex');
  const cases: unknown[] = [
    null,
    'not-an-object',
    [],
    makeSignedResponse({ algorithm: 'none' }),
    makeSignedResponse({ signatureHex: 'abc' }),
    makeSignedResponse({ signatureHex: 'g'.repeat(128) }),
    makeSignedResponse({ publicKeyHex: 'not-hex' }),
    makeSignedResponse({ publicKeyHex: otherPublicKeyHex }),
    makeSignedResponse({
      signedMessage: `${request.payloadHash}:${request.nonce}:${request.timestampMs + 1}`,
    }),
  ];
  for (const data of cases) {
    assert.equal(await validateSignResponse(data, request), null);
  }
});

test('requestAttestationSignature returns null for failed or malformed responses and accepts a valid one', async () => {
  const response = makeSignedResponse();
  const okFetch = fakeFetch(async () =>
    new Response(JSON.stringify(response), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  const accepted = await requestAttestationSignature(request, { fetchImpl: okFetch });
  assert.equal(accepted?.signatureHex, response.signatureHex);

  const replayFetch = fakeFetch(async () =>
    new Response(JSON.stringify({ error: 'Replay detected' }), { status: 409 }),
  );
  assert.equal(await requestAttestationSignature(request, { fetchImpl: replayFetch }), null);

  const badJsonFetch = fakeFetch(async () => new Response('{bad', { status: 200 }));
  assert.equal(await requestAttestationSignature(request, { fetchImpl: badJsonFetch }), null);

  const offlineFetch = fakeFetch(async () => {
    throw new Error('offline');
  });
  assert.equal(await requestAttestationSignature(request, { fetchImpl: offlineFetch }), null);
});

test('audit entries use L4 only after a verified signature and stay L2 otherwise', () => {
  assert.equal(auditStageForAttestation(true), 'L4_CRYPTO_ATTESTED');
  assert.equal(auditStageForAttestation(false), 'L2_SANDBOX_MUTATED');
});
