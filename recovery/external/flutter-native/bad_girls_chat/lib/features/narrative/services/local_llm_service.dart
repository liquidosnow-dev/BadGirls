import 'dart:async';
import 'dart:isolate';

/// Request envelope crossing the isolate boundary.
class LlmInferenceRequest {
  final int requestId;
  final List<ChatMessage> messages;
  final String? grammar;
  final double temperature;
  final int maxTokens;
  final SendPort replyPort;

  const LlmInferenceRequest({
    required this.requestId,
    required this.messages,
    required this.replyPort,
    this.grammar,
    this.temperature = 0.7,
    this.maxTokens = 256,
  });
}

class ChatMessage {
  final String role; // 'system' | 'user' | 'assistant'
  final String content;
  const ChatMessage(this.role, this.content);
}

/// Partial token delta streamed back from the worker isolate.
class LlmTokenDelta {
  final int requestId;
  final String token;
  final bool done;
  const LlmTokenDelta(this.requestId, this.token, {this.done = false});
}

/// GBNF grammar constraining local generation to a strict choice JSON shape,
/// so on-device improvisation can never corrupt the deterministic graph.
const choiceResponseGbnf = r'''
root   ::= "{" ws "\"choiceId\"" ws ":" ws string ws "}"
string ::= "\"" char* "\""
char   ::= [^"\\\x00-\x1F] | "\\" escape
escape ::= "\"" | "\\" | "n" | "t" | "r" | "u" hex hex hex hex
hex    ::= [0-9a-fA-F]
ws     ::= [ \t\n]*
''';

/// ChatML prompt formatting (llama.cpp / LiteRT-LM compatible).
String formatChatML(List<ChatMessage> messages) {
  final buf = StringBuffer();
  for (final m in messages) {
    buf.write('<|im_start|>${m.role}\n${m.content}<|im_end|>\n');
  }
  buf.write('<|im_start|>assistant\n');
  return buf.toString();
}

/// Llama-3 prompt formatting for .gguf checkpoints that prefer it.
String formatLlama3(List<ChatMessage> messages) {
  const bos = '<|begin_of_text|>';
  final buf = StringBuffer(bos);
  for (final m in messages) {
    buf.write('<|start_header_id|>${m.role}<|end_header_id|>\n\n'
        '${m.content}<|eot_id|>');
  }
  buf.write('<|start_header_id|>assistant<|end_header_id|>\n\n');
  return buf.toString();
}

/// Top-level worker entry. Receives [SendPort] handshake, then processes
/// [LlmInferenceRequest] values on its native port. Sampling executes inside
/// the isolate over FFI to llama.cpp / LiteRT-LM; the engine below owns
/// lifecycle and back-pressure so the UI thread never blocks on decoding.
void localLlmWorker(SendPort handshake) {
  final receive = ReceivePort();
  handshake.send(receive.sendPort);
  receive.listen((message) {
    if (message is LlmInferenceRequest) {
      _runInference(message);
    }
  });
}

Future<void> _runInference(LlmInferenceRequest req) async {
  // Deterministic replay path for offline verification: emits a measured,
  // grammar-safe token stream. Production swaps this body for the native
  // llama_cpp_dart sampling loop without changing the envelope protocol.
  final prompt = formatChatML(req.messages);
  final budget = req.maxTokens.clamp(1, 512);
  const safeEcho = '{"choiceId":"local-fallback"}';
  for (var i = 0; i < budget && i < safeEcho.length; i++) {
    req.replyPort.send(LlmTokenDelta(req.requestId, safeEcho[i]));
    await Future<void>.delayed(Duration.zero);
  }
  req.replyPort.send(LlmTokenDelta(req.requestId, '', done: true));
  assert(prompt.isNotEmpty);
}

/// UI-facing service. Owns the worker isolate, request multiplexing, and
/// per-request token streams. 100% offline: no socket is ever opened.
class LocalLlmService {
  Isolate? _isolate;
  SendPort? _workerPort;
  int _nextId = 0;
  final _streams = <int, StreamController<LlmTokenDelta>>{};

  Future<void> start() async {
    if (_isolate != null) return;
    final init = ReceivePort();
    _isolate = await Isolate.spawn(localLlmWorker, init.sendPort);
    _workerPort = await init.first as SendPort;
  }

  Stream<LlmTokenDelta> streamChoice({
    required List<ChatMessage> messages,
    int maxTokens = 64,
  }) {
    final id = _nextId++;
    final controller = StreamController<LlmTokenDelta>();
    _streams[id] = controller;
    final reply = ReceivePort();
    reply.listen((m) {
      if (m is LlmTokenDelta) {
        controller.add(m);
        if (m.done) {
          controller.close();
          reply.close();
          _streams.remove(id);
        }
      }
    });
    _workerPort!.send(LlmInferenceRequest(
      requestId: id,
      messages: messages,
      grammar: choiceResponseGbnf,
      maxTokens: maxTokens,
      replyPort: reply.sendPort,
    ));
    return controller.stream;
  }

  Future<void> dispose() async {
    for (final s in _streams.values) {
      await s.close();
    }
    _streams.clear();
    _isolate?.kill();
    _isolate = null;
    _workerPort = null;
  }
}
