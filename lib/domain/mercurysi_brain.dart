import 'dart:async';
import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

enum BrainBackend { frontier, uncensoredApi, localArchive }

class ChatModelEndpoint {
  final String id;
  final String label;
  final BrainBackend backend;
  final String modelId;

  const ChatModelEndpoint({
    required this.id,
    required this.label,
    required this.backend,
    required this.modelId,
  });
}

class VaultAccessStatus {
  final bool available;
  final String? fallbackReason;

  const VaultAccessStatus({required this.available, this.fallbackReason});
}

String scrubSecrets(String input) {
  return input
      .replaceAll(RegExp(r'AIza[A-Za-z0-9_-]{8,}'), '[REDACTED_GEMINI_KEY]')
      .replaceAll(RegExp(r'\bsk-(?:or-)?[A-Za-z0-9_-]{8,}'), '[REDACTED_API_KEY]')
      .replaceAll(RegExp(r'Bearer\s+[A-Za-z0-9._~+/=-]{6,}', caseSensitive: false),
          'Bearer [REDACTED_TOKEN]');
}

bool isValidByokKeyFormat(String? key) {
  if (key == null) return false;
  final trimmed = key.trim();
  if (trimmed.length < 12 || trimmed.length > 512) return false;
  if (RegExp(r'[\r\n\0\s\x00-\x1f\x7f]').hasMatch(trimmed)) return false;
  return true;
}

class MercurysiTeardownCard {
  final String targetSummary;
  final List<String> detectedEngines;
  final List<String> securityFindings;
  final List<String> recommendedActions;

  const MercurysiTeardownCard({
    required this.targetSummary,
    required this.detectedEngines,
    required this.securityFindings,
    required this.recommendedActions,
  });

  factory MercurysiTeardownCard.fromJson(Map<String, dynamic> json) {
    return MercurysiTeardownCard(
      targetSummary: scrubSecrets((json['targetSummary'] ?? '') as String),
      detectedEngines: List<String>.from(json['detectedEngines'] ?? const []),
      securityFindings: List<String>.from(json['securityFindings'] ?? const []),
      recommendedActions: List<String>.from(json['recommendedActions'] ?? const []),
    );
  }
}

class MercurysiBrainRouter {
  static const _geminiKeySlot = 'mercurysi_byok_gemini_v1';
  static const _openKeySlot = 'mercurysi_byok_open_v1';

  final FlutterSecureStorage _vault;
  final http.Client _httpClient;
  final String backendBaseUrl;
  final Duration requestTimeout;
  final int maxRetries;
  ChatModelEndpoint activeEndpoint;
  VaultAccessStatus lastVaultStatus = const VaultAccessStatus(available: true);

  MercurysiBrainRouter({
    required this.backendBaseUrl,
    FlutterSecureStorage? vault,
    http.Client? httpClient,
    this.requestTimeout = const Duration(seconds: 25),
    this.maxRetries = 1,
    this.activeEndpoint = const ChatModelEndpoint(
      id: 'gemini-hydrogen',
      label: 'Gemini 4 Hydrogen',
      backend: BrainBackend.frontier,
      modelId: 'gemini-4-hydrogen',
    ),
  })  : _httpClient = httpClient ?? http.Client(),
        _vault = vault ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(encryptedSharedPreferences: true),
              iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
            );

  Future<VaultAccessStatus> saveByokKeys({String? geminiKey, String? openKey}) async {
    try {
      if (geminiKey != null) {
        final clean = geminiKey.trim();
        if (clean.isEmpty) {
          await _vault.delete(key: _geminiKeySlot);
        } else {
          if (!isValidByokKeyFormat(clean)) {
            throw const FormatException('Malformed Gemini BYOK key.');
          }
          await _vault.write(key: _geminiKeySlot, value: clean);
        }
      }
      if (openKey != null) {
        final clean = openKey.trim();
        if (clean.isEmpty) {
          await _vault.delete(key: _openKeySlot);
        } else {
          if (!isValidByokKeyFormat(clean)) {
            throw const FormatException('Malformed Open/Uncensored BYOK key.');
          }
          await _vault.write(key: _openKeySlot, value: clean);
        }
      }
      lastVaultStatus = const VaultAccessStatus(available: true);
    } on PlatformException catch (e) {
      lastVaultStatus = VaultAccessStatus(
        available: false,
        fallbackReason: scrubSecrets('Keychain/Keystore unavailable (${e.code})'),
      );
    }
    return lastVaultStatus;
  }

  Future<(String?, String?)> _readVaultKeysSafely() async {
    try {
      final gKey = await _vault.read(key: _geminiKeySlot);
      final oKey = await _vault.read(key: _openKeySlot);
      lastVaultStatus = const VaultAccessStatus(available: true);
      return (
        isValidByokKeyFormat(gKey) ? gKey!.trim() : null,
        isValidByokKeyFormat(oKey) ? oKey!.trim() : null,
      );
    } on PlatformException catch (e) {
      lastVaultStatus = VaultAccessStatus(
        available: false,
        fallbackReason: scrubSecrets('Keychain/Keystore read degraded (${e.code})'),
      );
      return (null, null);
    }
  }

  Future<String> sendChatMessage({
    required String message,
    List<Map<String, String>> history = const [],
  }) async {
    final (gKey, oKey) = await _readVaultKeysSafely();
    final uri = Uri.parse('$backendBaseUrl/api/gemini/chat');
    final backendWire = switch (activeEndpoint.backend) {
      BrainBackend.uncensoredApi => 'uncensored_api',
      BrainBackend.localArchive => 'local_archive',
      BrainBackend.frontier => 'frontier',
    };

    for (var attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        final response = await _httpClient
            .post(
              uri,
              headers: {
                'Content-Type': 'application/json',
                'x-mercurysi-brain': activeEndpoint.id,
                if (gKey != null) 'x-byok-gemini-key': gKey,
                if (oKey != null) 'x-byok-open-key': oKey,
              },
              body: jsonEncode({
                'model': activeEndpoint.modelId,
                'backend': backendWire,
                'history': history,
                'message': message,
              }),
            )
            .timeout(requestTimeout);

        final decoded = jsonDecode(response.body) as Map<String, dynamic>;
        if (response.statusCode == 401 || response.statusCode == 403) {
          throw Exception(scrubSecrets(
              (decoded['error'] ?? 'Unauthorized BYOK credentials') as String));
        }
        if ((response.statusCode == 429 || response.statusCode >= 500) && attempt < maxRetries) {
          await Future<void>.delayed(Duration(milliseconds: 150 * (attempt + 1)));
          continue;
        }
        if (response.statusCode >= 400) {
          throw Exception(scrubSecrets(
              (decoded['error'] ?? 'Mercurysi chat request failed (${response.statusCode})')
                  as String));
        }
        return (decoded['text'] ?? '') as String;
      } on TimeoutException {
        if (attempt < maxRetries) continue;
        throw Exception('Mercurysi chat request timed out after ${requestTimeout.inSeconds}s.');
      }
    }
    throw Exception('Exhausted Mercurysi retry budget.');
  }
}
