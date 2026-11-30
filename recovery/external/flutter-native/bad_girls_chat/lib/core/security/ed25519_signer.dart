import 'package:cryptography/cryptography.dart';

/// Ed25519 signer for attestation events. The keypair is generated once at
/// L1 (identity provisioning) and held in platform secure storage in
/// production; this class only performs the signing operations.
class Ed25519Signer {
  final SimpleKeyPair _keyPair;
  final Ed25519 _algorithm = Ed25519();

  Ed25519Signer._(this._keyPair);

  static Future<Ed25519Signer> generate() async {
    final kp = await Ed25519().newKeyPair();
    return Ed25519Signer._(kp);
  }

  static Future<Ed25519Signer> fromSeed(List<int> seed32) async {
    if (seed32.length != 32) {
      throw ArgumentError('Ed25519 seed must be exactly 32 bytes');
    }
    final kp = await Ed25519().newKeyPairFromSeed(seed32);
    return Ed25519Signer._(kp);
  }

  Future<List<int>> publicKeyBytes() async =>
      (await _keyPair.extractPublicKey()).bytes;

  Future<Signature> sign(List<int> message) =>
      _algorithm.sign(message, keyPair: _keyPair);

  Future<bool> verify(List<int> message, Signature signature) =>
      _algorithm.verify(message, signature: signature);
}
