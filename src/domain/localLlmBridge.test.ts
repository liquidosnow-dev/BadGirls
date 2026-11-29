import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalLLMServiceImpl, SpscRingBuffer } from './localLlmBridge';

test('SpscRingBuffer handles wraparound, capacity bounds, and FIFO ordering', () => {
  const ring = new SpscRingBuffer(4, ['a', 'b']);
  assert.equal(ring.used, 2);
  assert.equal(ring.tryPush('c'), true);
  assert.equal(ring.tryPush('d'), true);
  assert.equal(ring.isFull, true);
  assert.equal(ring.tryPush('overflow'), false);
  assert.equal(ring.snapshot().droppedCount, 1);

  assert.equal(ring.tryPop(), 'a');
  assert.equal(ring.tryPop(), 'b');
  assert.equal(ring.tryPush('e'), true);
  assert.equal(ring.tryPush('f'), true);

  assert.equal(ring.tryPop(), 'c');
  assert.equal(ring.tryPop(), 'd');
  assert.equal(ring.tryPop(), 'e');
  assert.equal(ring.tryPop(), 'f');
  assert.equal(ring.tryPop(), null);
  assert.equal(ring.isEmpty, true);
});

test('LocalLLMServiceImpl streams tokens and recovers cleanly from OOM respawn', async () => {
  const service = new LocalLLMServiceImpl(4, []);
  const streamed: string[] = [];
  for await (const tok of service.streamCompletion(['t1', 't2', 't3', 't4', 't5'])) {
    streamed.push(tok);
  }
  assert.deepEqual(streamed, ['t1', 't2', 't3', 't4', 't5']);

  service.produceNextToken('tok:0xaa');
  service.beginOomRecovery();
  let snap = service.getTelemetry();
  assert.equal(snap.state, 'Recovering');
  assert.equal(snap.finalizerAttached, false);
  assert.equal(snap.ring.used, 0);

  service.completeOomRespawn();
  snap = service.getTelemetry();
  assert.equal(snap.state, 'Ready');
  assert.equal(snap.isolateId, 2);
  assert.equal(snap.oomRecoveries, 1);
  assert.equal(snap.finalizerAttached, true);
  assert.equal(snap.ffiDescriptor.libraryName, 'libmercurysi_llm.so');
  assert.ok(snap.ffiDescriptor.symbols.includes('llm_ffi_submit_prompt'));

  const loaded = service.loadModel('dolphin-gguf-q5', { quantization: 'Q5_K_M', contextWindow: 8192 });
  assert.equal(loaded.modelId, 'dolphin-gguf-q5');
  assert.equal(loaded.quantization, 'Q5_K_M');

  const promptTokens: string[] = [];
  for await (const tok of service.streamPrompt('verify offline ffi isolate')) {
    promptTokens.push(tok);
  }
  assert.equal(promptTokens.length, 4);
  assert.equal(promptTokens[0], 'verify#0');
});
