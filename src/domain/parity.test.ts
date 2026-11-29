import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  Ed25519AttestationVerifier,
  buildMerkleTree,
  canonicalizeJson,
  extractMerkleProof,
  verifyMerkleInclusion,
} from './attestation';
import { validateGenUIPayload, validateSafeUri } from './genUiCatalog';

interface GoldenVectorsFixture {
  jcs_vectors: Array<{ name: string; input: unknown; expected_jcs: string }>;
  merkle_vectors: Array<{ name: string; leaves: string[] }>;
  genui_vectors: Array<{
    name: string;
    input: unknown[];
    expected_trusted_count: number;
    expected_rejected_count: number;
  }>;
  uri_safety_vectors?: Array<{ uri: string; allowed: boolean }>;
}

test('Cross-runtime parity against tests/fixtures/golden_vectors.json', async () => {
  const fixturePath = path.resolve(process.cwd(), 'tests/fixtures/golden_vectors.json');
  const vectors = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as GoldenVectorsFixture;

  // 1. JCS Parity
  for (const vec of vectors.jcs_vectors) {
    assert.equal(canonicalizeJson(vec.input), vec.expected_jcs, `JCS mismatch on ${vec.name}`);
  }

  // 2. Domain-separated Merkle Tree Parity
  for (const mvec of vectors.merkle_vectors) {
    const tree = await buildMerkleTree(mvec.leaves);
    assert.equal(tree.root.length, 64, `Invalid Merkle root length on ${mvec.name}`);
    for (let i = 0; i < mvec.leaves.length; i++) {
      const proof = extractMerkleProof(tree.levels, i);
      const verified = await verifyMerkleInclusion(mvec.leaves[i], proof, tree.root);
      assert.equal(verified, true, `Merkle inclusion failed at leaf ${i} (${mvec.name})`);
    }
  }

  // 3. GenUI Guard & URI Safety Parity
  for (const gvec of vectors.genui_vectors) {
    const res = validateGenUIPayload(gvec.input);
    assert.equal(
      res.widgets.length,
      gvec.expected_trusted_count,
      `Trusted widget count mismatch on ${gvec.name}`,
    );
    assert.equal(
      res.rejectedCount,
      gvec.expected_rejected_count,
      `Rejected widget count mismatch on ${gvec.name}`,
    );
  }

  for (const uvec of vectors.uri_safety_vectors ?? []) {
    const uriRes = validateSafeUri(uvec.uri);
    assert.equal(uriRes.safe, uvec.allowed, `URI safety mismatch on ${uvec.uri}`);
  }
});

test('Ed25519AttestationVerifier validates SPKI DER (88-hex) and raw (64-hex) signatures offline', async () => {
  const verifier = new Ed25519AttestationVerifier();
  const keys = crypto.generateKeyPairSync('ed25519');
  const spkiDerHex = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
  assert.equal(spkiDerHex.startsWith('302a300506032b6570032100'), true);
  assert.equal(spkiDerHex.length, 88);

  const raw32Hex = spkiDerHex.slice(24);
  assert.equal(raw32Hex.length, 64);

  const payloadHashHex = crypto
    .createHash('sha256')
    .update('storycore-l4-checkpoint')
    .digest('hex');
  const signatureHex = crypto
    .sign(null, Buffer.from(payloadHashHex, 'utf8'), keys.privateKey)
    .toString('hex');

  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex,
      signatureHex,
      spkiPublicKeyHex: spkiDerHex,
    }),
    true,
  );

  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex,
      signatureHex,
      spkiPublicKeyHex: raw32Hex,
    }),
    true,
  );

  // Tampered payload hash must fail
  const tamperedHash = `${payloadHashHex.slice(0, -1)}${payloadHashHex.endsWith('0') ? '1' : '0'}`;
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex: tamperedHash,
      signatureHex,
      spkiPublicKeyHex: spkiDerHex,
    }),
    false,
  );

  // Zeroed signature must fail
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex,
      signatureHex: '0'.repeat(128),
      spkiPublicKeyHex: spkiDerHex,
    }),
    false,
  );
});

test('Ed25519AttestationVerifier validates challenge-bound nonce and timestamp messages offline', async () => {
  const verifier = new Ed25519AttestationVerifier();
  const keys = crypto.generateKeyPairSync('ed25519');
  const spkiDerHex = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');

  const payloadHashHex = crypto
    .createHash('sha256')
    .update('mercurysi-challenge-bound-entry')
    .digest('hex');
  const signedMessage = `${payloadHashHex}:nonce-abc-123:1760000000000`;
  const signatureHex = crypto
    .sign(null, Buffer.from(signedMessage, 'utf8'), keys.privateKey)
    .toString('hex');

  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex,
      signedMessage,
      signatureHex,
      spkiPublicKeyHex: spkiDerHex,
    }),
    true,
  );

  // Mismatched hash prefix must fail even with valid signature for another message
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex: 'f'.repeat(64),
      signedMessage,
      signatureHex,
      spkiPublicKeyHex: spkiDerHex,
    }),
    false,
  );

  // Tampered nonce fails Ed25519 verification
  assert.equal(
    await verifier.verifyAttestation({
      payloadHashHex,
      signedMessage: `${payloadHashHex}:nonce-tampered:1760000000000`,
      signatureHex,
      spkiPublicKeyHex: spkiDerHex,
    }),
    false,
  );
});
