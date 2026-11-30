import assert from 'node:assert/strict';
import test from 'node:test';
import { unknownRuntimeEvidence } from '../design-system/liquid-glass/runtimeEvidence';

test('runtime evidence fails closed to unknown when no browser measurement exists', () => {
  const evidence = unknownRuntimeEvidence();
  assert.equal(evidence.state, 'unknown');
  assert.equal(evidence.webgl2Available, false);
  assert.equal(evidence.shaderCompile, 'unknown');
  assert.equal(evidence.programLink, 'unknown');
  assert.equal(evidence.renderer, null);
  assert.equal(evidence.frameTimeMs, null);
  assert.equal(evidence.observedAt, null);
  assert.equal(evidence.freshUntil, null);
  assert.deepEqual(evidence.extensions, []);
  assert.deepEqual(evidence.limits, {});
});
