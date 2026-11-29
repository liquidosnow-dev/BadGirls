import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'mercurysi_brain.dart' show isValidByokKeyFormat, scrubSecrets;

class GeminiByokException implements Exception {
  final int statusCode;
  final String message;
  final String? hint;

  GeminiByokException(this.statusCode, String rawMessage, [String? rawHint])
      : message = scrubSecrets(rawMessage),
        hint = rawHint != null ? scrubSecrets(rawHint) : null;

  @override
  String toString() => hint != null ? '$message ($hint)' : message;
}

class GeminiByokClient {
  final Uri baseOrigin;
  final http.Client _httpClient;
  final String? Function() _byokKeyProvider;
  final Duration requestTimeout;
  final int maxRetries;

  GeminiByokClient({
    required this.baseOrigin,
    required String? Function() byokKeyProvider,
    http.Client? httpClient,
    this.requestTimeout = const Duration(seconds: 25),
    this.maxRetries = 1,
  })  : _byokKeyProvider = byokKeyProvider,
        _httpClient = httpClient ?? http.Client();

  Future<Map<String, dynamic>> postGemini(
    String path,
    Map<String, dynamic> body,
  ) async {
    if (!path.startsWith('/api/gemini/')) {
      throw ArgumentError('Path must target /api/gemini/*');
    }

    final uri = baseOrigin.replace(path: path);
    final headers = <String, String>{'Content-Type': 'application/json'};

    if (uri.origin == baseOrigin.origin) {
      final key = _byokKeyProvider()?.trim();
      if (isValidByokKeyFormat(key)) {
        headers['x-byok-gemini-key'] = key!;
      }
    }

    for (var attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        final res = await _httpClient
            .post(
              uri,
              headers: headers,
              body: jsonEncode(body),
            )
            .timeout(requestTimeout);

        final decoded = jsonDecode(res.body) as Map<String, dynamic>;
        if (res.statusCode == 401 || res.statusCode == 403 || res.statusCode == 400) {
          throw GeminiByokException(
            res.statusCode,
            (decoded['error'] as String?) ?? 'Authorization or validation failed',
            decoded['hint'] as String?,
          );
        }
        if ((res.statusCode == 429 || res.statusCode >= 500) && attempt < maxRetries) {
          await Future<void>.delayed(Duration(milliseconds: 120 * (attempt + 1)));
          continue;
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          throw GeminiByokException(
            res.statusCode,
            (decoded['error'] as String?) ?? 'Gemini request failed',
            decoded['hint'] as String?,
          );
        }
        return decoded;
      } on TimeoutException {
        if (attempt < maxRetries) continue;
        throw GeminiByokException(504, 'Gemini request timed out after ${requestTimeout.inSeconds}s');
      }
    }
    throw GeminiByokException(503, 'Exhausted transient retry budget');
  }

  Future<Map<String, dynamic>> chat({
    required String message,
    String model = 'gemini-4-hydrogen',
    String? systemInstruction,
    List<Map<String, String>> history = const [],
  }) {
    return postGemini('/api/gemini/chat', {
      'model': model,
      'message': message,
      if (systemInstruction != null) 'systemInstruction': systemInstruction,
      'history': history,
    });
  }

  Future<Map<String, dynamic>> reasonAudit({
    required String prompt,
    String mode = 'fast',
    String? contextJson,
  }) {
    return postGemini('/api/gemini/reason-audit', {
      'mode': mode,
      'prompt': prompt,
      if (contextJson != null) 'contextJson': contextJson,
    });
  }

  Future<Map<String, dynamic>> generateGenUiCard({
    required String caseTitle,
    required String nodeText,
    List<String> unlockedClues = const [],
  }) {
    return postGemini('/api/gemini/genui-card', {
      'caseTitle': caseTitle,
      'nodeText': nodeText,
      'unlockedClues': unlockedClues,
    });
  }
}
