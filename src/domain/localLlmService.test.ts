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

test('LocalLLMServiceImpl supports any standard harness (rust_cdylib, cpp_llama_abi, wasm_worker) plus custom harnesses', async () => {
  // 1. Standard harnesses
  const rustService = new LocalLLMServiceImpl(8, 'rust_cdylib');
  assert.equal(rustService.getTelemetry().ffiBridge.runtimeTarget, 'rust_cdylib');
  assert.equal(rustService.getTelemetry().ffiBridge.libraryName, 'libmercurysi_llm.so');

  const cppService = new LocalLLMServiceImpl(8, 'cpp_llama_abi');
  assert.equal(cppService.getTelemetry().ffiBridge.runtimeTarget, 'cpp_llama_abi');
  assert.equal(cppService.getTelemetry().ffiBridge.libraryName, 'libllama_ffi.so');

  const wasmService = new LocalLLMServiceImpl(8, 'wasm_worker');
  assert.equal(wasmService.getTelemetry().ffiBridge.runtimeTarget, 'wasm_worker');
  assert.equal(wasmService.getTelemetry().ffiBridge.libraryName, 'mercurysi_llm_worker.wasm');

  // 2. Custom Harness registration & execution
  const customEvents: string[] = [];
  LocalLLMServiceImpl.registerHarness('custom_enterprise_vllm', {
    name: 'custom_enterprise_vllm',
    libraryName: 'libvllm_engine.so',
    abiVersion: '2.4.0',
    metadata: { provider: 'CustomEnterpriseVLLM', numaNodes: 2 },
    bindings: {
      async llmFfiInitCtx(modelPath, ctx, threads) {
        customEvents.push(`custom_init:${modelPath}:${ctx}:${threads}`);
        return '0x0000cafebabe0042';
      },
      async llmFfiSubmitPrompt(ptr, reqId, prompt, nCtx) {
        customEvents.push(`custom_submit:${reqId}:${nCtx}:${prompt}`);
      },
      async llmFfiPollRing() {
        return { token: 'Enterprise-Custom-OK', done: true };
      },
      llmFfiAbort(_ptr, reqId) {
        customEvents.push(`custom_abort:${reqId}`);
      },
      async llmFfiFreeCtx(ptr) {
        customEvents.push(`custom_free:${ptr}`);
      },
    },
  });

  assert.ok(LocalLLMServiceImpl.getAvailableHarnesses().includes('custom_enterprise_vllm'));

  const customService = new LocalLLMServiceImpl(8, 'custom_enterprise_vllm');
  const customTelemetry = customService.getTelemetry();
  assert.equal(customTelemetry.ffiBridge.runtimeTarget, 'custom_enterprise_vllm');
  assert.equal(customTelemetry.ffiBridge.libraryName, 'libvllm_engine.so');
  assert.equal(customTelemetry.ffiBridge.abiVersion, '2.4.0');
  assert.equal(customTelemetry.ffiBridge.customMetadata?.provider, 'CustomEnterpriseVLLM');

  await customService.loadModel('/models/enterprise.gguf', { contextWindow: 8192, threads: 8 });
  assert.deepEqual(customEvents, ['custom_init:/models/enterprise.gguf:8192:8']);

  const streamOutput: string[] = [];
  for await (const chunk of customService.streamInference('test custom prompt', { nCtx: 8192, requestId: 'req_custom_1' })) {
    streamOutput.push(chunk);
  }
  assert.deepEqual(streamOutput, ['Enterprise-Custom-OK']);
  assert.ok(customEvents.includes('custom_submit:req_custom_1:8192:test custom prompt'));

  await customService.dispose();
  assert.ok(customEvents.includes('custom_free:0x0000cafebabe0042'));

  // Cleanup harness
  assert.equal(LocalLLMServiceImpl.unregisterHarness('custom_enterprise_vllm'), true);
});

