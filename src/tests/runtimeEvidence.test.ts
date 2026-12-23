import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyRestoredProbe,
  recordContextLost,
  recordContextRestored,
  unknownRuntimeEvidence,
} from '../design-system/liquid-glass/runtimeEvidence';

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

test('a context loss and restore cycle records each event once after the re-probe', () => {
  const verified = {
    ...unknownRuntimeEvidence(),
    state: 'verified' as const,
    webgl2Available: true,
    shaderCompile: 'passed' as const,
    programLink: 'passed' as const,
    frameTimeMs: 16.7,
  };

  const lost = recordContextLost(verified);
  assert.equal(lost.state, 'failed');
  assert.deepEqual(lost.contextEvents, ['lost']);
  assert.match(lost.diagnostics.join(' '), /WebGL context lost/);

  const restored = recordContextRestored(lost);
  assert.equal(restored.state, 'unknown');
  assert.deepEqual(restored.contextEvents, ['lost', 'restored']);

  const probe = {
    ...restored,
    state: 'verified' as const,
    contextEvents: [] as Array<'lost' | 'restored'>,
    diagnostics: [] as string[],
  };
  const merged = applyRestoredProbe(restored, probe);
  assert.equal(merged.state, 'verified');
  assert.equal(merged.frameTimeMs, 16.7);
  assert.deepEqual(merged.contextEvents, ['lost', 'restored']);
  assert.match(merged.diagnostics.join(' '), /resources reconstructed/);
});

test('repeated context loss and restore cycles append one event per transition', () => {
  let evidence = unknownRuntimeEvidence();
  evidence = recordContextLost(evidence);
  evidence = recordContextRestored(evidence);
  evidence = applyRestoredProbe(evidence, { ...unknownRuntimeEvidence(), state: 'verified' });
  evidence = recordContextLost(evidence);
  evidence = recordContextRestored(evidence);
  evidence = applyRestoredProbe(evidence, { ...unknownRuntimeEvidence(), state: 'verified' });

  assert.deepEqual(evidence.contextEvents, ['lost', 'restored', 'lost', 'restored']);
});
