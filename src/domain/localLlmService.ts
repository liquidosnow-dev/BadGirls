import {
  type FfiNativeBridgeDescriptor,
  type FfiRuntimeTarget,
  type LoadedModelDescriptor,
  SpscRingBuffer,
} from './localLlmBridge';

export type LocalLlmWorkerStatus =
  | 'unloaded'
  | 'loading'
  | 'ready'
  | 'streaming'
  | 'cancelled'
  | 'error'
  | 'disposed';

export interface LocalLlmLoadOptions {
  modelId?: string;
  quantization?: 'Q4_K_M' | 'Q5_K_M' | 'Q8_0';
  contextWindow?: number;
  threads?: number;
}

export interface LocalLlmModelHandle extends LoadedModelDescriptor {
  modelPath: string;
  loadedAt: number;
}

export interface LocalLlmInferenceOptions {
  nCtx: number;
  requestId?: string;
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  stopSequences?: string[];
  signal?: AbortSignal;
}

export interface LocalLlmWorkerTelemetry {
  status: LocalLlmWorkerStatus;
  activeRequestId: string | null;
  loadedModel: LocalLlmModelHandle | null;
  ffiBridge: FfiNativeBridgeDescriptor;
  ringOccupancy: number;
  ringCapacity: number;
}

/**
 * Low-level C-ABI binding contract expected from future Rust (cdylib / napi-rs)
 * or C++ (llama.cpp) native FFI worker libraries.
 */
export interface FfiWorkerBindings {
  llmFfiInitCtx(modelPath: string, contextWindow: number, threads: number): Promise<string>;
  llmFfiSubmitPrompt(
    nativeCtxPtrHex: string,
    requestId: string,
    prompt: string,
    nCtx: number,
    maxTokens: number,
  ): Promise<void>;
  llmFfiPollRing(nativeCtxPtrHex: string, requestId: string): Promise<{ token: string | null; done: boolean }>;
  llmFfiAbort(nativeCtxPtrHex: string, requestId: string): void | Promise<void>;
  llmFfiFreeCtx(nativeCtxPtrHex: string): Promise<void>;
}

export interface CustomHarnessConfig {
  name: string;
  libraryName?: string;
  abiVersion?: string;
  symbols?: readonly string[];
  bindings: FfiWorkerBindings;
  metadata?: Record<string, unknown>;
}

/**
 * Contract for non-blocking background FFI worker execution (Rust cdylib / C++ llama.cpp ABI).
 * Implementations run native inference off the UI thread and stream text tokens asynchronously.
 */
export interface LocalLLMService {
  readonly status: LocalLlmWorkerStatus;
  loadModel(modelPath: string, options?: LocalLlmLoadOptions): Promise<LocalLlmModelHandle>;
  streamInference(
    prompt: string,
    options: { nCtx: number } & Partial<LocalLlmInferenceOptions>,
  ): AsyncGenerator<string>;
  cancelInference(): void;
  getTelemetry(): LocalLlmWorkerTelemetry;
  dispose(): Promise<void>;
}

/**
 * Stub implementation simulating a dedicated background FFI isolate / Web Worker
 * backed by an SPSC ring buffer for non-blocking offline LLM inference.
 * Supports any runtime harness (Rust cdylib, C++ llama.cpp, WASM worker) plus custom user harnesses.
 */
export class LocalLLMServiceImpl implements LocalLLMService {
  private static readonly _customHarnessRegistry = new Map<string, CustomHarnessConfig>();

  /**
   * Registers a custom harness configuration or FFI bindings for use across the application.
   */
  static registerHarness(name: string, harness: CustomHarnessConfig | FfiWorkerBindings): void {
    const config: CustomHarnessConfig =
      'bindings' in harness && typeof (harness as CustomHarnessConfig).bindings?.llmFfiInitCtx === 'function'
        ? (harness as CustomHarnessConfig)
        : {
            name,
            bindings: harness as FfiWorkerBindings,
            libraryName: `lib${name}.so`,
            abiVersion: '1.0.0',
            symbols: [
              'llm_ffi_init_ctx',
              'llm_ffi_submit_prompt',
              'llm_ffi_poll_ring',
              'llm_ffi_abort',
              'llm_ffi_free_ctx',
            ],
          };
    LocalLLMServiceImpl._customHarnessRegistry.set(name, config);
  }

  static unregisterHarness(name: string): boolean {
    return LocalLLMServiceImpl._customHarnessRegistry.delete(name);
  }

  static getRegisteredHarness(name: string): CustomHarnessConfig | undefined {
    return LocalLLMServiceImpl._customHarnessRegistry.get(name);
  }

  static getAvailableHarnesses(): string[] {
    return [
      'rust_cdylib',
      'cpp_llama_abi',
      'wasm_worker',
      ...Array.from(LocalLLMServiceImpl._customHarnessRegistry.keys()),
    ];
  }

  private _status: LocalLlmWorkerStatus = 'unloaded';
  private _loadedModel: LocalLlmModelHandle | null = null;
  private _activeRequestId: string | null = null;
  private _cancelRequested = false;
  private _requestSeq = 0;
  private readonly _ring: SpscRingBuffer;
  private readonly _ffiBridge: FfiNativeBridgeDescriptor;
  private readonly _ffiBindings?: FfiWorkerBindings;

  constructor(
    ringCapacity = 16,
    runtimeTarget: FfiRuntimeTarget = 'rust_cdylib',
    ffiBindings?: FfiWorkerBindings,
    options?: {
      libraryName?: string;
      abiVersion?: string;
      customHarness?: CustomHarnessConfig;
    },
  ) {
    this._ring = new SpscRingBuffer(ringCapacity);
    const registered = LocalLLMServiceImpl.getRegisteredHarness(runtimeTarget);
    const activeBindings = ffiBindings ?? options?.customHarness?.bindings ?? registered?.bindings;
    this._ffiBindings = activeBindings;

    let libraryName = options?.libraryName ?? registered?.libraryName;
    if (!libraryName) {
      if (runtimeTarget === 'rust_cdylib') libraryName = 'libmercurysi_llm.so';
      else if (runtimeTarget === 'cpp_llama_abi') libraryName = 'libllama_ffi.so';
      else if (runtimeTarget === 'wasm_worker') libraryName = 'mercurysi_llm_worker.wasm';
      else libraryName = `lib${String(runtimeTarget)}.so`;
    }

    this._ffiBridge = {
      runtimeTarget,
      libraryName,
      abiVersion: options?.abiVersion ?? registered?.abiVersion ?? '1.0.0',
      symbols: registered?.symbols ?? [
        'llm_ffi_init_ctx',
        'llm_ffi_submit_prompt',
        'llm_ffi_poll_ring',
        'llm_ffi_abort',
        'llm_ffi_free_ctx',
      ],
      sharedRingBytes: ringCapacity * 64,
      customMetadata: options?.customHarness?.metadata ?? registered?.metadata,
    };
  }

  get status(): LocalLlmWorkerStatus {
    return this._status;
  }

  async loadModel(
    modelPath: string,
    options: LocalLlmLoadOptions = {},
  ): Promise<LocalLlmModelHandle> {
    if (this._status === 'disposed') {
      throw new Error('Cannot load model after LocalLLMServiceImpl has been disposed.');
    }
    const trimmedPath = modelPath.trim();
    if (!trimmedPath) {
      throw new Error('Model path must be a non-empty GGUF/weights path.');
    }
    if (/[\0\r\n]/.test(trimmedPath) || trimmedPath.includes('..')) {
      throw new Error('Model path contains disallowed control sequences or path traversal.');
    }

    const rawCtx = options.contextWindow ?? 4096;
    if (!Number.isFinite(rawCtx) || rawCtx < 128 || rawCtx > 32768) {
      throw new Error('contextWindow (nCtx) must be a finite integer between 128 and 32768.');
    }
    const contextWindow = Math.trunc(rawCtx);

    const rawThreads = options.threads ?? 4;
    const threads = Number.isFinite(rawThreads)
      ? Math.max(1, Math.min(16, Math.trunc(rawThreads)))
      : 4;

    this._status = 'loading';
    // Cooperative event-loop yield modeling async worker isolate weight mmap
    await Promise.resolve();

    const inferredId =
      options.modelId?.trim() ||
      trimmedPath.split('/').pop()?.replace(/\.gguf$/i, '') ||
      'local-gguf-q4';
    const nativeHandlePtrHex = this._ffiBindings
      ? await this._ffiBindings.llmFfiInitCtx(trimmedPath, contextWindow, threads)
      : '0x00007f9a40200000';

    this._loadedModel = {
      modelId: inferredId,
      modelPath: trimmedPath,
      quantization: options.quantization ?? 'Q4_K_M',
      contextWindow,
      threads,
      nativeHandlePtrHex,
      loadedAt: Date.now(),
    };
    this._status = 'ready';
    return { ...this._loadedModel };
  }

  async *streamInference(
    prompt: string,
    options: { nCtx: number } & Partial<LocalLlmInferenceOptions> = { nCtx: 4096 },
  ): AsyncGenerator<string> {
    if (this._status === 'disposed') {
      throw new Error('Cannot run inference on a disposed LocalLLMServiceImpl worker.');
    }
    if (!this._loadedModel) {
      throw new Error('No local model loaded. Call loadModel(modelPath) before streamInference().');
    }
    if (this._status === 'streaming') {
      throw new Error('An inference stream is already active; await or cancelInference() first.');
    }

    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      throw new Error('Prompt must be non-empty.');
    }

    const requestedNCtx = Number.isFinite(options.nCtx) ? Math.trunc(options.nCtx) : 4096;
    const nCtx = Math.max(128, Math.min(requestedNCtx, this._loadedModel.contextWindow));
    const requestId = options.requestId ?? `ffi_req_${++this._requestSeq}`;
    this._activeRequestId = requestId;
    this._cancelRequested = false;
    this._status = 'streaming';
    this._ring.clear();

    const maxTokens = Math.max(1, Math.min(2048, options.maxTokens ?? 12));
    const onAbort = () => {
      this._cancelRequested = true;
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      if (this._ffiBindings) {
        await this._ffiBindings.llmFfiSubmitPrompt(
          this._loadedModel.nativeHandlePtrHex,
          requestId,
          cleanPrompt,
          nCtx,
          maxTokens,
        );
        for (let i = 0; i < maxTokens; i++) {
          await Promise.resolve();
          if (this._cancelRequested || options.signal?.aborted) {
            void this._ffiBindings.llmFfiAbort(this._loadedModel.nativeHandlePtrHex, requestId);
            this._status = 'cancelled';
            return;
          }
          const polled = await this._ffiBindings.llmFfiPollRing(
            this._loadedModel.nativeHandlePtrHex,
            requestId,
          );
          if (polled.token !== null && polled.token.length > 0) {
            yield polled.token;
          }
          if (polled.done) break;
        }
        this._status = 'ready';
        return;
      }

      const seedWords = cleanPrompt
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 4)
        .map((w) => w.toLowerCase());

      const simulatedResponseWords = [
        `[FFI:${this._loadedModel.modelId}:nCtx=${nCtx}]`,
        'Analyzed',
        ...seedWords,
        'via',
        'non-blocking',
        'ring-buffer',
        'worker.',
      ].slice(0, maxTokens);

      for (let i = 0; i < simulatedResponseWords.length; i++) {
        // Yield before polling native ring so UI rendering & input stay non-blocking
        await Promise.resolve();

        if (this._cancelRequested || options.signal?.aborted) {
          this._status = 'cancelled';
          return;
        }

        const rawToken = i === 0 ? simulatedResponseWords[i] : ` ${simulatedResponseWords[i]}`;
        if (!this._ring.tryPush(rawToken)) {
          this._ring.tryPop();
          this._ring.tryPush(rawToken);
        }
        const poppedToken = this._ring.tryPop() ?? rawToken;
        yield poppedToken;
      }
      this._status = 'ready';
    } finally {
      options.signal?.removeEventListener('abort', onAbort);
      this._activeRequestId = null;
      this._ring.clear();
      if (this._status === 'streaming' || this._status === 'cancelled') {
        this._status = 'ready';
      }
    }
  }

  cancelInference(requestId?: string): void {
    if (requestId && this._activeRequestId && requestId !== this._activeRequestId) {
      return;
    }
    this._cancelRequested = true;
    this._ring.clear();
    if (this._ffiBindings && this._loadedModel && this._activeRequestId) {
      void this._ffiBindings.llmFfiAbort(this._loadedModel.nativeHandlePtrHex, this._activeRequestId);
    }
    if (this._status === 'streaming') {
      this._status = 'cancelled';
    }
  }

  getTelemetry(): LocalLlmWorkerTelemetry {
    const snap = this._ring.snapshot();
    return {
      status: this._status,
      activeRequestId: this._activeRequestId,
      loadedModel: this._loadedModel ? { ...this._loadedModel } : null,
      ffiBridge: { ...this._ffiBridge },
      ringOccupancy: snap.used,
      ringCapacity: snap.capacity,
    };
  }

  async dispose(): Promise<void> {
    this.cancelInference();
    if (this._ffiBindings && this._loadedModel) {
      await this._ffiBindings.llmFfiFreeCtx(this._loadedModel.nativeHandlePtrHex);
    }
    this._loadedModel = null;
    this._activeRequestId = null;
    this._status = 'disposed';
  }
}
