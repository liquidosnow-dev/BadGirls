import 'dart:async';
import 'dart:collection';
import 'dart:ffi' as ffi;
import 'dart:io';
import 'dart:isolate';

enum IsolateWorkerState { uninitialized, ready, streaming, recovering, disposed }

/// C/Rust FFI native ABI signatures (`libmercurysi_llm.so` / `libllama_ffi.dylib`).
typedef LlmInitCtxNative = ffi.Pointer<ffi.Void> Function(ffi.Int32 contextSize, ffi.Int32 threads);
typedef LlmInitCtxDart = ffi.Pointer<ffi.Void> Function(int contextSize, int threads);

typedef LlmSubmitPromptNative = ffi.Int32 Function(ffi.Pointer<ffi.Void> ctx, ffi.Pointer<ffi.Uint8> utf8Ptr, ffi.Int32 len);
typedef LlmSubmitPromptDart = int Function(ffi.Pointer<ffi.Void> ctx, ffi.Pointer<ffi.Uint8> utf8Ptr, int len);

typedef LlmFreeCtxNative = ffi.Void Function(ffi.Pointer<ffi.Void> ctx);
typedef LlmFreeCtxDart = void Function(ffi.Pointer<ffi.Void> ctx);

/// Thin FFI symbol resolver that falls back cleanly to deterministic stub mode
/// when the native Rust/C++ cdylib is not compiled onto the host platform.
class NativeLlmFfiBindings {
  final ffi.DynamicLibrary? library;
  late final LlmFreeCtxDart? freeCtx;
  late final ffi.NativeFinalizer? contextFinalizer;

  NativeLlmFfiBindings._(this.library) {
    if (library != null) {
      final freeSym = library!.lookup<ffi.NativeFunction<LlmFreeCtxNative>>('llm_ffi_free_ctx');
      freeCtx = freeSym.asFunction<LlmFreeCtxDart>();
      contextFinalizer = ffi.NativeFinalizer(freeSym.cast<ffi.Void>());
    } else {
      freeCtx = null;
      contextFinalizer = null;
    }
  }

  static NativeLlmFfiBindings tryLoad({String? overridePath}) {
    final candidates = <String>[
      if (overridePath != null && overridePath.isNotEmpty) overridePath,
      if (Platform.isAndroid || Platform.isLinux) 'libmercurysi_llm.so',
      if (Platform.isMacOS || Platform.isIOS) 'libmercurysi_llm.dylib',
      if (Platform.isWindows) 'mercurysi_llm.dll',
    ];
    for (final path in candidates) {
      try {
        return NativeLlmFfiBindings._(ffi.DynamicLibrary.open(path));
      } catch (_) {
        // Continue probing fallback paths or run in stub mode
      }
    }
    return NativeLlmFfiBindings._(null);
  }

  bool get isNativeLoaded => library != null;
}

/// Lock-free style SPSC token ring mirroring shared-memory FFI Pointer<Uint8> staging.
class SpscTokenRing {
  final int capacity;
  final List<String?> _slots;
  int _writeIdx = 0;
  int _readIdx = 0;
  int _count = 0;

  SpscTokenRing(this.capacity)
      : assert(capacity >= 2),
        _slots = List<String?>.filled(capacity, null);

  int get used => _count;
  bool get isFull => _count >= capacity;
  bool get isEmpty => _count == 0;

  bool tryPush(String token) {
    if (isFull) return false;
    _slots[_writeIdx] = token;
    _writeIdx = (_writeIdx + 1) % capacity;
    _count++;
    return true;
  }

  String? tryPop() {
    if (isEmpty) return null;
    final token = _slots[_readIdx];
    _slots[_readIdx] = null;
    _readIdx = (_readIdx + 1) % capacity;
    _count--;
    return token;
  }

  void clear() {
    for (var i = 0; i < capacity; i++) {
      _slots[i] = null;
    }
    _writeIdx = 0;
    _readIdx = 0;
    _count = 0;
  }
}

class _WorkerCommand {
  final String type; // 'infer' | 'abort' | 'shutdown'
  final String? prompt;
  final SendPort? replyPort;

  const _WorkerCommand(this.type, {this.prompt, this.replyPort});
}

/// Non-blocking Rust/C++ FFI isolate worker stub for offline LLM inference.
/// Offloads tokenization & native generation onto a dedicated background Isolate
/// and streams tokens back over a SpscTokenRing + SendPort channel.
class LocalLLMServiceImpl implements ffi.Finalizable {
  final SpscTokenRing ring;
  final NativeLlmFfiBindings ffiBindings;

  Isolate? _workerIsolate;
  ReceivePort? _bootPort;
  SendPort? _workerCommandPort;

  IsolateWorkerState state = IsolateWorkerState.uninitialized;
  int isolateGeneration = 1;
  int oomRecoveryCount = 0;
  bool finalizerAttached = false;

  LocalLLMServiceImpl({int ringCapacity = 8, String? nativeLibraryPath})
      : ring = SpscTokenRing(ringCapacity),
        ffiBindings = NativeLlmFfiBindings.tryLoad(overridePath: nativeLibraryPath);

  Future<void> initializeWorker() async {
    _bootPort?.close();
    _bootPort = ReceivePort();
    _workerIsolate = await Isolate.spawn(_ffiWorkerEntry, _bootPort!.sendPort);
    _workerCommandPort = await _bootPort!.first as SendPort;
    state = IsolateWorkerState.ready;
    finalizerAttached = true;
  }

  static void _ffiWorkerEntry(SendPort mainPort) {
    final inbox = ReceivePort();
    mainPort.send(inbox.sendPort);

    var aborted = false;
    inbox.listen((dynamic rawCmd) async {
      if (rawCmd is! _WorkerCommand) return;
      if (rawCmd.type == 'shutdown') {
        inbox.close();
        Isolate.exit();
      }
      if (rawCmd.type == 'abort') {
        aborted = true;
        return;
      }
      if (rawCmd.type == 'infer' && rawCmd.replyPort != null) {
        aborted = false;
        final tokens = (rawCmd.prompt ?? '')
            .trim()
            .split(RegExp(r'\s+'))
            .where((t) => t.isNotEmpty)
            .toList();
        for (final tok in tokens) {
          if (aborted) break;
          rawCmd.replyPort!.send(tok);
          await Future<void>.delayed(Duration.zero);
        }
        rawCmd.replyPort!.send(null); // EOF sentinel
      }
    });
  }

  /// Streams tokens without blocking the Flutter UI isolate.
  Stream<String> streamInference(String prompt) async* {
    if (state == IsolateWorkerState.uninitialized) {
      await initializeWorker();
    }
    if (state != IsolateWorkerState.ready) {
      throw StateError('Worker isolate is $state; cannot run inference.');
    }
    state = IsolateWorkerState.streaming;
    final tokenPort = ReceivePort();

    try {
      if (_workerCommandPort != null) {
        _workerCommandPort!.send(_WorkerCommand('infer', prompt: prompt, replyPort: tokenPort.sendPort));
        await for (final dynamic frame in tokenPort) {
          if (frame == null) break;
          final token = frame as String;
          if (!ring.tryPush(token)) {
            final drained = ring.tryPop();
            if (drained != null) yield drained;
            ring.tryPush(token);
          }
          final popped = ring.tryPop();
          if (popped != null) yield popped;
        }
      } else {
        final queue = Queue<String>.from(prompt.trim().split(RegExp(r'\s+')).where((t) => t.isNotEmpty));
        while (queue.isNotEmpty) {
          ring.tryPush(queue.removeFirst());
          final next = ring.tryPop();
          if (next != null) yield next;
          await Future<void>.delayed(Duration.zero);
        }
      }
    } finally {
      tokenPort.close();
      if (state == IsolateWorkerState.streaming) {
        state = IsolateWorkerState.ready;
      }
    }
  }

  void abortGeneration() {
    _workerCommandPort?.send(const _WorkerCommand('abort'));
    if (state == IsolateWorkerState.streaming) {
      state = IsolateWorkerState.ready;
    }
  }

  Future<void> recoverFromOom() async {
    state = IsolateWorkerState.recovering;
    finalizerAttached = false;
    ring.clear();
    _workerIsolate?.kill(priority: Isolate.immediate);
    _workerIsolate = null;
    _workerCommandPort = null;
    isolateGeneration += 1;
    oomRecoveryCount += 1;
    await initializeWorker();
  }

  void dispose() {
    ring.clear();
    _workerCommandPort?.send(const _WorkerCommand('shutdown'));
    _workerIsolate?.kill(priority: Isolate.immediate);
    _bootPort?.close();
    _workerIsolate = null;
    _workerCommandPort = null;
    finalizerAttached = false;
    state = IsolateWorkerState.disposed;
  }
}
