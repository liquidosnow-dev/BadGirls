export type IsolateLifecycleState = 'Uninitialized' | 'Ready' | 'Streaming' | 'Recovering' | 'Disposed';

export type FfiRuntimeTarget =
  | 'rust_cdylib'
  | 'cpp_llama_abi'
  | 'wasm_worker'
  | 'custom'
  | (string & {});

export interface FfiNativeBridgeDescriptor {
  runtimeTarget: FfiRuntimeTarget;
  libraryName: string;
  abiVersion: string;
  symbols: readonly string[];
  sharedRingBytes: number;
  customMetadata?: Record<string, unknown>;
}

export interface LoadedModelDescriptor {
  modelId: string;
  quantization: 'Q4_K_M' | 'Q5_K_M' | 'Q8_0';
  contextWindow: number;
  threads: number;
  nativeHandlePtrHex: string;
}

export interface SpscRingSnapshot {
  capacity: number;
  slots: string[];
  writePtr: number;
  readPtr: number;
  used: number;
  isFull: boolean;
  isEmpty: boolean;
  droppedCount: number;
}

export interface IsolateTelemetrySnapshot {
  isolateId: number;
  state: IsolateLifecycleState;
  finalizerAttached: boolean;
  oomRecoveries: number;
  totalProduced: number;
  totalConsumed: number;
  loadedModel: LoadedModelDescriptor | null;
  ffiDescriptor: FfiNativeBridgeDescriptor;
  ring: SpscRingSnapshot;
}

/**
 * Lock-free style Single-Producer Single-Consumer circular ring buffer
 * mirroring Dart FFI Pointer.asTypedList() shared-memory token staging.
 */
export class SpscRingBuffer {
  public readonly capacity: number;
  private slots: string[];
  private writePtr = 0;
  private readPtr = 0;
  private count = 0;
  private droppedCount = 0;

  constructor(capacity = 8, initialTokens: string[] = []) {
    if (!Number.isInteger(capacity) || capacity < 2) {
      throw new Error('SpscRingBuffer capacity must be an integer >= 2.');
    }
    this.capacity = capacity;
    this.slots = new Array<string>(capacity).fill('');
    for (const token of initialTokens.slice(0, capacity)) {
      this.tryPush(token);
    }
  }

  get used(): number {
    return this.count;
  }

  get isFull(): boolean {
    return this.count >= this.capacity;
  }

  get isEmpty(): boolean {
    return this.count === 0;
  }

  tryPush(token: string): boolean {
    if (this.isFull) {
      this.droppedCount++;
      return false;
    }
    this.slots[this.writePtr] = token;
    this.writePtr = (this.writePtr + 1) % this.capacity;
    this.count++;
    return true;
  }

  tryPop(): string | null {
    if (this.isEmpty) {
      return null;
    }
    const token = this.slots[this.readPtr];
    this.slots[this.readPtr] = '';
    this.readPtr = (this.readPtr + 1) % this.capacity;
    this.count--;
    return token;
  }

  clear(): void {
    this.slots.fill('');
    this.writePtr = 0;
    this.readPtr = 0;
    this.count = 0;
  }

  snapshot(): SpscRingSnapshot {
    return {
      capacity: this.capacity,
      slots: [...this.slots],
      writePtr: this.writePtr,
      readPtr: this.readPtr,
      used: this.count,
      isFull: this.isFull,
      isEmpty: this.isEmpty,
      droppedCount: this.droppedCount,
    };
  }
}

/**
 * TypeScript contract & deterministic worker bridge stub for LocalLLMServiceImpl
 * (Rust/C++ FFI isolate pool + NativeFinalizer detach guard + SPSC ring buffer).
 */
export class LocalLLMServiceImpl {
  private isolateId = 1;
  private state: IsolateLifecycleState = 'Ready';
  private finalizerAttached = true;
  private oomRecoveries = 0;
  private totalProduced = 0;
  private totalConsumed = 0;
  private aborted = false;
  private loadedModel: LoadedModelDescriptor | null;
  private readonly ffiDescriptor: FfiNativeBridgeDescriptor;
  private readonly ring: SpscRingBuffer;

  constructor(
    capacity = 8,
    seedTokens: string[] = ['tok:0x41', 'tok:0x42', 'tok:0x43'],
    runtimeTarget: 'rust_cdylib' | 'cpp_llama_abi' = 'rust_cdylib',
  ) {
    this.ring = new SpscRingBuffer(capacity, seedTokens);
    this.totalProduced = Math.min(capacity, seedTokens.length);
    this.ffiDescriptor = {
      runtimeTarget,
      libraryName: runtimeTarget === 'rust_cdylib' ? 'libmercurysi_llm.so' : 'libllama_ffi.so',
      abiVersion: '1.0.0',
      symbols: [
        'llm_ffi_init_ctx',
        'llm_ffi_submit_prompt',
        'llm_ffi_poll_ring',
        'llm_ffi_abort',
        'llm_ffi_free_ctx',
      ],
      sharedRingBytes: capacity * 64,
    };
    this.loadedModel = {
      modelId: 'local-gguf-q4',
      quantization: 'Q4_K_M',
      contextWindow: 4096,
      threads: 4,
      nativeHandlePtrHex: '0x00007f9a4010c000',
    };
  }

  loadModel(
    modelId: string,
    options?: { quantization?: 'Q4_K_M' | 'Q5_K_M' | 'Q8_0'; contextWindow?: number; threads?: number },
  ): LoadedModelDescriptor {
    if (this.state === 'Disposed') {
      throw new Error('Cannot load model into a disposed LocalLLMServiceImpl isolate.');
    }
    this.loadedModel = {
      modelId: modelId.trim() || 'local-gguf-q4',
      quantization: options?.quantization ?? 'Q4_K_M',
      contextWindow: options?.contextWindow ?? 4096,
      threads: options?.threads ?? 4,
      nativeHandlePtrHex: `0x00007f9a${(40100000 + this.isolateId * 4096).toString(16)}`,
    };
    this.state = 'Ready';
    this.finalizerAttached = true;
    return this.loadedModel;
  }

  produceNextToken(customToken?: string): { pushed: boolean; token: string } {
    if (this.state !== 'Ready' && this.state !== 'Streaming') {
      throw new Error(`Cannot produce tokens while isolate state is ${this.state}.`);
    }
    const snap = this.ring.snapshot();
    const token =
      customToken ??
      `tok:0x${((snap.writePtr * 17 + 10) % 255).toString(16).padStart(2, '0')}`;
    const pushed = this.ring.tryPush(token);
    if (pushed) {
      this.totalProduced++;
    }
    return { pushed, token };
  }

  consumeNextFrame(): string | null {
    if (this.state === 'Disposed') {
      return null;
    }
    const token = this.ring.tryPop();
    if (token !== null) {
      this.totalConsumed++;
    }
    return token;
  }

  abortGeneration(): void {
    this.aborted = true;
    if (this.state === 'Streaming') {
      this.state = 'Ready';
    }
  }

  async *streamCompletion(promptTokens: string[]): AsyncGenerator<string> {
    if (this.state !== 'Ready') {
      throw new Error('LocalLLMServiceImpl isolate is not ready.');
    }
    this.aborted = false;
    this.state = 'Streaming';

    try {
      for (const chunk of promptTokens) {
        if (this.aborted || this.state !== 'Streaming') break;
        if (!this.ring.tryPush(chunk)) {
          const drained = this.consumeNextFrame();
          if (drained) yield drained;
          this.ring.tryPush(chunk);
        } else {
          this.totalProduced++;
        }
        const next = this.consumeNextFrame();
        if (next !== null) {
          yield next;
        }
        // Yield macrotask/microtask slice so UI isolate never blocks
        await Promise.resolve();
      }
      while (!this.ring.isEmpty && !this.aborted && this.state === 'Streaming') {
        const rem = this.consumeNextFrame();
        if (rem !== null) yield rem;
      }
    } finally {
      if (this.state === 'Streaming') {
        this.state = 'Ready';
      }
    }
  }

  async *streamPrompt(prompt: string): AsyncGenerator<string> {
    const cleanWords = prompt
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 6);
    const tokens =
      cleanWords.length > 0
        ? cleanWords.map((word, idx) => `${word.slice(0, 8)}#${idx}`)
        : ['ack:ok', 'eof'];
    yield* this.streamCompletion(tokens);
  }

  beginOomRecovery(): void {
    this.aborted = true;
    this.state = 'Recovering';
    this.finalizerAttached = false;
    this.loadedModel = null;
    this.ring.clear();
  }

  completeOomRespawn(): void {
    this.isolateId += 1;
    this.oomRecoveries += 1;
    this.state = 'Ready';
    this.finalizerAttached = true;
    this.loadedModel = {
      modelId: 'local-gguf-q4',
      quantization: 'Q4_K_M',
      contextWindow: 4096,
      threads: 4,
      nativeHandlePtrHex: `0x00007f9a${(40100000 + this.isolateId * 4096).toString(16)}`,
    };
  }

  dispose(): void {
    this.aborted = true;
    this.ring.clear();
    this.finalizerAttached = false;
    this.loadedModel = null;
    this.state = 'Disposed';
  }

  getTelemetry(): IsolateTelemetrySnapshot {
    return {
      isolateId: this.isolateId,
      state: this.state,
      finalizerAttached: this.finalizerAttached,
      oomRecoveries: this.oomRecoveries,
      totalProduced: this.totalProduced,
      totalConsumed: this.totalConsumed,
      loadedModel: this.loadedModel ? { ...this.loadedModel } : null,
      ffiDescriptor: { ...this.ffiDescriptor },
      ring: this.ring.snapshot(),
    };
  }
}
