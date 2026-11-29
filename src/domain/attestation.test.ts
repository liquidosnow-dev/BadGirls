import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceAttestationStage,
  buildMerkleTree,
  canonicalizeJson,
  extractMerkleProof,
  hashLeaf,
  hashNode,
  verifyMerkleInclusion,
} from './attestation';

test('canonicalizeJson sorts nested keys deterministically per RFC 8785', () => {
  const a = canonicalizeJson({ z: 1, a: { d: true, b: 'ok' } });
  const b = canonicalizeJson({ a: { b: 'ok', d: true }, z: 1 });
  assert.equal(a, b);
  assert.equal(a, '{"a":{"b":"ok","d":true},"z":1}');
});

test('domain-separated Merkle hashes distinguish leaf (0x00) vs internal node (0x01)', async () => {
  const leaf = await hashLeaf('hello');
  const node = await hashNode(leaf, leaf);
  assert.equal(leaf.length, 64);
  assert.equal(node.length, 64);
  assert.notEqual(leaf, node);
});

test('buildMerkleTree and verifyMerkleInclusion verify multi-leaf audit rollups', async () => {
  const payloads = [
    canonicalizeJson({ seq: 1, event: 'CASE_START' }),
    canonicalizeJson({ seq: 2, event: 'CLUE_UNLOCKED', clue: 'clue_brass_cipher' }),
    canonicalizeJson({ seq: 3, event: 'ENDING_REACHED', ending: 'ending_audit_exposed' }),
  ];

  const tree = await buildMerkleTree(payloads);
  assert.equal(tree.root.length, 64);
  assert.equal(tree.leafHashes.length, 3);

  for (let i = 0; i < payloads.length; i++) {
    const proof = extractMerkleProof(tree.levels, i);
    const ok = await verifyMerkleInclusion(payloads[i], proof, tree.root);
    assert.equal(ok, true, `Proof failed for leaf index ${i}`);
  }

  const tamperedOk = await verifyMerkleInclusion(
    '{"seq":2,"event":"TAMPERED"}',
    extractMerkleProof(tree.levels, 1),
    tree.root,
  );
  assert.equal(tamperedOk, false);
});

test('advanceAttestationStage enforces fail-closed sequential L0-L5 transitions', () => {
  const skip = advanceAttestationStage('L0_NOT_RUN', 'L2_SANDBOX_MUTATED', true);
  assert.equal(skip.allowed, false);
  assert.equal(skip.nextStage, 'L0_NOT_RUN');

  const blockedInvariant = advanceAttestationStage(
    'L2_SANDBOX_MUTATED',
    'L3_INVARIANTS_PASSED',
    false,
  );
  assert.equal(blockedInvariant.allowed, false);

  const ok = advanceAttestationStage('L2_SANDBOX_MUTATED', 'L3_INVARIANTS_PASSED', true);
  assert.equal(ok.allowed, true);
  assert.equal(ok.nextStage, 'L3_INVARIANTS_PASSED');
});
