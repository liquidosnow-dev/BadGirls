import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalLLMServiceImpl } from './localLlmService';

test('LocalLLMServiceImpl loadModel, streamInference, and cancelInference work non-blockingly', async () => {
  const service = new LocalLLMServiceImpl(8, 'rust_cdylib');
  assert.equal(service.status, 'unloaded');

  const handle = await service.loadModel('/models/mercurysi-3b-q4.gguf', {
    quantization: 'Q4_K_M',
    contextWindow: 4096,
    threads: 4,
  });
  assert.equal(handle.modelId, 'mercurysi-3b-q4');
  assert.equal(service.status, 'ready');
  assert.equal(service.getTelemetry().ffiBridge.libraryName, 'libmercurysi_llm.so');

  const tokens: string[] = [];
  for await (const token of service.streamInference('Verify midnight ledger root', { nCtx: 2048 })) {
    tokens.push(token);
  }
  assert.ok(tokens.length >= 4);
  assert.ok(tokens[0].includes('nCtx=2048'));
  assert.equal(service.status, 'ready');

  // Verify synchronous cancelInference() stops streaming early cleanly
  const cancelledTokens: string[] = [];
  for await (const token of service.streamInference('Long forensic synthesis trace', {
    nCtx: 1024,
    requestId: 'req_abort_test',
  })) {
    cancelledTokens.push(token);
    if (cancelledTokens.length === 2) {
      service.cancelInference();
    }
  }
  assert.equal(cancelledTokens.length, 2);
  assert.equal(service.status, 'ready');

  await service.dispose();
  assert.equal(service.status, 'disposed');
});

test('LocalLLMServiceImpl delegates to injected FfiWorkerBindings when provided', async () => {
  const calls: string[] = [];
  const polled = [
    { token: 'Rust', done: false },
    { token: ' FFI', done: true },
  ];
  const service = new LocalLLMServiceImpl(8, 'rust_cdylib', {
    async llmFfiInitCtx(modelPath) {
      calls.push(`init:${modelPath}`);
      return '0x0000deadbeef0001';
    },
    async llmFfiSubmitPrompt(_ptr, reqId, _prompt, nCtx) {
      calls.push(`submit:${reqId}:${nCtx}`);
    },
    async llmFfiPollRing() {
      return polled.shift() ?? { token: null, done: true };
    },
    llmFfiAbort(_ptr, reqId) {
      calls.push(`abort:${reqId}`);
    },
    async llmFfiFreeCtx(ptr) {
      calls.push(`free:${ptr}`);
    },
  });

  const handle = await service.loadModel('/weights/llama.gguf');
  assert.equal(handle.nativeHandlePtrHex, '0x0000deadbeef0001');

  let text = '';
  for await (const token of service.streamInference('ping', { nCtx: 2048, requestId: 'req_1' })) {
    text += token;
  }
  assert.equal(text, 'Rust FFI');

  await service.dispose();
  assert.deepEqual(calls, ['init:/weights/llama.gguf', 'submit:req_1:2048', 'free:0x0000deadbeef0001']);
});
