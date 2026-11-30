import test from 'node:test';
import assert from 'node:assert/strict';
import { projectEvidenceState } from '../design-system/liquid-glass/evidenceVisualModel';

test('verified presentation requires a source reference, timestamp, and verifier method', () => {
  const result = projectEvidenceState({
    state: 'verified',
    label: 'Signature verified',
    sourceRef: 'attestation:42',
    observedAt: '2026-11-30T12:00:00.000Z',
    verificationMethod: 'Ed25519Verifier/v1',
  });
  assert.equal(result.canShowVerifiedMark, true);
  assert.equal(result.className, 'los-evidence los-evidence--verified');
  assert.match(result.accessibleDescription, /attestation:42/);
});

test('a claimed verified state without provenance is downgraded to unverified', () => {
  const result = projectEvidenceState({
    state: 'verified',
    label: 'Looks good',
    sourceRef: null,
    observedAt: null,
  });
  assert.equal(result.canShowVerifiedMark, false);
  assert.equal(result.className, 'los-evidence los-evidence--unverified');
  assert.match(result.accessibleDescription, /No evidence reference/);
});

test('active, stale, failed, and unverified states never show a verified mark', () => {
  for (const state of ['active', 'stale', 'failed', 'unverified'] as const) {
    const result = projectEvidenceState({
      state,
      label: state,
      sourceRef: null,
      observedAt: null,
      reason: state === 'failed' ? 'signature mismatch' : null,
    });
    assert.equal(result.canShowVerifiedMark, false, state);
    assert.ok(result.className.endsWith('--' + state), state);
  }
});

test('failed state includes the failure reason in its accessible description', () => {
  const result = projectEvidenceState({
    state: 'failed',
    label: 'Signature check',
    sourceRef: 'attestation:43',
    observedAt: '2026-11-30T12:01:00.000Z',
    reason: 'signature mismatch',
  });
  assert.match(result.accessibleDescription, /signature mismatch/);
});
