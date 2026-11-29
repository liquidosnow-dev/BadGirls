import 'dart:collection';
import 'dart:convert';
import 'dart:typed_data';
import 'package:cryptography/cryptography.dart';

class AttestationKeyRing {
  String activeKeyId;
  final Map<String, String> _keys = <String, String>{};
  final Set<String> _revokedKeyIds = <String>{};

  AttestationKeyRing({
    required this.activeKeyId,
    required Map<String, String> keys,
    Set<String>? revokedKeyIds,
  }) {
    keys.forEach((k, v) {
      _keys[k] = v.trim().toLowerCase();
    });
    if (revokedKeyIds != null) {
      _revokedKeyIds.addAll(revokedKeyIds);
    }
  }

  String? resolvePublicKey(String keyId) {
    if (_revokedKeyIds.contains(keyId)) return null;
    return _keys[keyId];
  }

  void revokeKey(String keyId) {
    _revokedKeyIds.add(keyId);
  }

  void rotateKey(String newKeyId, String spkiOrRawHex, {bool revokePrevious = true}) {
    if (revokePrevious && activeKeyId.isNotEmpty && activeKeyId != newKeyId) {
      _revokedKeyIds.add(activeKeyId);
    }
    _keys[newKeyId] = spkiOrRawHex.trim().toLowerCase();
    activeKeyId = newKeyId;
  }

  bool isRevoked(String keyId) => _revokedKeyIds.contains(keyId);
}

class ReplayCheckResult {
  final bool ok;
  final String? reason;

  const ReplayCheckResult({required this.ok, this.reason});
}

class AttestationReplayGuard {
  final int maxClockSkewMs;
  final int maxEntries;
  final LinkedHashMap<String, int> _seenNonces = LinkedHashMap<String, int>();

  AttestationReplayGuard({
    this.maxClockSkewMs = 300000,
    this.maxEntries = 4096,
  });

  ReplayCheckResult checkAndRecord(String nonce, int timestampMs, {int? nowMs}) {
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final cleanNonce = nonce.trim();
    if (cleanNonce.isEmpty || cleanNonce.length > 128) {
      return const ReplayCheckResult(ok: false, reason: 'Missing or oversized nonce.');
    }
    if ((now - timestampMs).abs() > maxClockSkewMs) {
      return const ReplayCheckResult(
        ok: false,
        reason: 'Timestamp outside allowed 5-minute clock-skew window.',
      );
    }
    if (_seenNonces.containsKey(cleanNonce)) {
      return ReplayCheckResult(
        ok: false,
        reason: 'Replay nonce rejected: "$cleanNonce" already consumed.',
      );
    }
    if (_seenNonces.length >= maxEntries) {
      _seenNonces.remove(_seenNonces.keys.first);
    }
    _seenNonces[cleanNonce] = timestampMs;
    return const ReplayCheckResult(ok: true);
  }
}

class Ed25519AttestationVerifier {
  static const String _spkiDerPrefixHex = '302a300506032b6570032100';
  final Ed25519 _algorithm = Ed25519();

  Future<bool> verifyAttestation({
    required String payloadHashHex,
    required String signatureHex,
    required String spkiPublicKeyHex,
    String? signedMessage,
    String? nonce,
    int? timestampMs,
    AttestationReplayGuard? replayGuard,
    int? nowMs,
  }) async {
    try {
      final cleanHash = payloadHashHex.trim();
      if (!RegExp(r'^[a-fA-F0-9]{64}$').hasMatch(cleanHash)) {
        return false;
      }

      if (nonce != null && timestampMs != null && replayGuard != null) {
        final replayCheck = replayGuard.checkAndRecord(nonce, timestampMs, nowMs: nowMs);
        if (!replayCheck.ok) {
          return false;
        }
      }

      final rawPubBytes = _extractRaw32BytePublicKey(spkiPublicKeyHex);
      final sigBytes = _hexToBytes(signatureHex);
      if (rawPubBytes.length != 32 || sigBytes.length != 64) {
        return false;
      }

      final publicKey = SimplePublicKey(rawPubBytes, type: KeyPairType.ed25519);
      final signature = Signature(sigBytes, publicKey: publicKey);

      final effectiveMsg = signedMessage ??
          (nonce != null ? '$cleanHash:$nonce:${timestampMs ?? 0}' : cleanHash);
      final messageBytes = utf8.encode(effectiveMsg);
      return await _algorithm.verify(messageBytes, signature: signature);
    } catch (_) {
      return false;
    }
  }

  Future<bool> verifyWithKeyRing({
    required String keyId,
    required AttestationKeyRing keyRing,
    required String payloadHashHex,
    required String signatureHex,
    String? signedMessage,
    String? nonce,
    int? timestampMs,
    AttestationReplayGuard? replayGuard,
    int? nowMs,
  }) async {
    final keyHex = keyRing.resolvePublicKey(keyId);
    if (keyHex == null) return false;
    return verifyAttestation(
      payloadHashHex: payloadHashHex,
      signatureHex: signatureHex,
      spkiPublicKeyHex: keyHex,
      signedMessage: signedMessage,
      nonce: nonce,
      timestampMs: timestampMs,
      replayGuard: replayGuard,
      nowMs: nowMs,
    );
  }

  Uint8List _extractRaw32BytePublicKey(String hexKey) {
    final normalized = hexKey.trim().toLowerCase();
    if (normalized.length == 88 && normalized.startsWith(_spkiDerPrefixHex)) {
      return _hexToBytes(normalized.substring(_spkiDerPrefixHex.length));
    }
    if (normalized.length == 64) {
      return _hexToBytes(normalized);
    }
    throw ArgumentError('Invalid Ed25519 public key length or SPKI DER header');
  }

  Uint8List _hexToBytes(String hex) {
    final clean = hex.trim();
    if (!RegExp(r'^[a-fA-F0-9]+$').hasMatch(clean) || clean.length % 2 != 0) {
      throw ArgumentError('Invalid hex string');
    }
    final out = Uint8List(clean.length ~/ 2);
    for (var i = 0; i < clean.length; i += 2) {
      out[i ~/ 2] = int.parse(clean.substring(i, i + 2), radix: 16);
    }
    return out;
  }
}
