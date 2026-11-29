import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:storycore/domain/attestation.dart';
import 'package:storycore/domain/ed25519_verifier.dart';
import 'package:storycore/domain/gen_ui_catalog.dart';

void main() {
  test('Cross-runtime JCS, Merkle, GenUI, URI safety, KeyRing, Replay, and Ed25519 parity', () async {
    final raw = File('tests/fixtures/golden_vectors.json').readAsStringSync();
    final vectors = jsonDecode(raw) as Map<String, dynamic>;

    for (final vec in vectors['jcs_vectors'] as List) {
      expect(
        canonicalizeJson(vec['input']),
        equals(vec['expected_jcs']),
        reason: 'JCS drift on ${vec['name']}',
      );
    }

    expect(() => parseJsonNoDuplicates('{"a":1,"a":2}'), throwsFormatException);

    for (final mvec in vectors['merkle_vectors'] as List) {
      final leaves = mvec['leaves'] as List;
      final tree = buildMerkleTree(leaves);
      expect(tree.rootHex.length, equals(64));
      for (var i = 0; i < leaves.length; i++) {
        expect(verifyMerkleInclusion(leaves[i], tree.proofs[i], tree.rootHex), isTrue);
      }
      if (leaves.isNotEmpty) {
        expect(
          verifyMerkleInclusion('${leaves[0]} ', tree.proofs[0], tree.rootHex),
          isFalse,
        );
      }
    }

    for (final gvec in vectors['genui_vectors'] as List) {
      final res = validateGenUiPayload(gvec['input']);
      expect(res.trustedCards.length, equals(gvec['expected_trusted_count']));
      expect(res.rejectedReasons.length, equals(gvec['expected_rejected_count']));
    }

    for (final uvec in vectors['uri_safety_vectors'] as List) {
      final uriRes = validateSafeUri(uvec['uri']);
      expect(uriRes.valid, equals(uvec['allowed']), reason: 'URI check ${uvec['uri']}');
    }

    final ring = AttestationKeyRing(
      activeKeyId: 'k1',
      keys: {'k1': '302a300506032b6570032100${'aa' * 32}'},
    );
    ring.rotateKey('k2', '302a300506032b6570032100${'bb' * 32}', revokePrevious: true);
    expect(ring.resolvePublicKey('k1'), isNull);
    expect(ring.resolvePublicKey('k2'), isNotNull);

    final guard = AttestationReplayGuard();
    expect(guard.checkAndRecord('n_1', 1000000, nowMs: 1000010).ok, isTrue);
    expect(guard.checkAndRecord('n_1', 1000020, nowMs: 1000030).ok, isFalse);
    expect(guard.checkAndRecord('n_2', 100000, nowMs: 1000000).ok, isFalse);

    final verifier = Ed25519AttestationVerifier();
    final invalid = await verifier.verifyAttestation(
      payloadHashHex: '0' * 64,
      signatureHex: '0' * 128,
      spkiPublicKeyHex: '302a300506032b6570032100${'0' * 64}',
    );
    expect(invalid, isFalse);
  });
}
