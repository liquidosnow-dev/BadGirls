import 'dart:convert';
import 'package:cryptography/cryptography.dart';
import 'jcs_canonicalizer.dart';
import 'merkle_rollup.dart';
import 'ed25519_signer.dart';
import '../../features/dialogue/domain/contracts/dialogue_domain_contracts_v2.dart';

/// Fail-closed 6-stage lifecycle. Transitions outside the allowed map
/// throw StateError immediately — the engine halts rather than attest
/// a state it cannot prove.
enum LiquidStage { L0_bootstrap, L1_identity, L2_graphLoaded, L3_sessionActive, L4_attested, L5_sealed }

const _allowed = <LiquidStage, Set<LiquidStage>>{
  LiquidStage.L0_bootstrap: {LiquidStage.L1_identity, LiquidStage.L5_sealed},
  LiquidStage.L1_identity: {LiquidStage.L2_graphLoaded, LiquidStage.L5_sealed},
  LiquidStage.L2_graphLoaded: {LiquidStage.L3_sessionActive, LiquidStage.L5_sealed},
  LiquidStage.L3_sessionActive: {LiquidStage.L4_attested, LiquidStage.L2_graphLoaded, LiquidStage.L5_sealed},
  LiquidStage.L4_attested: {LiquidStage.L3_sessionActive, LiquidStage.L5_sealed},
  LiquidStage.L5_sealed: {},
};

class AttestationEvent {
  final int sequence;
  final LiquidStage stage;
  final String type;
  final Map<String, Object?> payload;

  const AttestationEvent({
    required this.sequence,
    required this.stage,
    required this.type,
    required this.payload,
  });

  Map<String, Object?> toJson() => {
        'sequence': sequence,
        'stage': stage.name,
        'type': type,
        'payload': payload,
      };
}

class SealedLedgerEntry {
  final AttestationEvent event;
  final String jcsPayload;
  final List<int> signature;
  final List<int> publicKey;
  final String merkleRootAfter;

  const SealedLedgerEntry({
    required this.event,
    required this.jcsPayload,
    required this.signature,
    required this.publicKey,
    required this.merkleRootAfter,
  });

  Map<String, Object?> toJson() => {
        'event': event.toJson(),
        'jcs': jcsPayload,
        'signatureHex': signature.map((b) => b.toRadixString(16).padLeft(2, '0')).join(),
        'publicKeyHex': publicKey.map((b) => b.toRadixString(16).padLeft(2, '0')).join(),
        'merkleRootAfter': merkleRootAfter,
      };
}

/// Zero-trust attestation engine: every lifecycle event is canonicalized
/// (RFC 8785 JCS), signed (Ed25519), and committed into a domain-separated
/// Merkle rollup. Verification replays leaves and checks the root.
class AttestationLogger implements AttestationLedgerRepository {
  final Ed25519Signer _signer;
  final MerkleRollup _rollup = MerkleRollup();
  final List<SealedLedgerEntry> _entries = [];
  LiquidStage _stage = LiquidStage.L0_bootstrap;
  int _sequence = 0;

  AttestationLogger(this._signer);

  LiquidStage get stage => _stage;
  List<SealedLedgerEntry> get entries => List.unmodifiable(_entries);

  void transitionTo(LiquidStage next) {
    if (!_allowed[_stage]!.contains(next)) {
      throw StateError(
          'BLOCKED: illegal attestation transition ${_stage.name} -> ${next.name}');
    }
    _stage = next;
  }

  @override
  Future<void> append(Map<String, Object?> event) async {
    final type = event['type'];
    if (type is! String || type.isEmpty) {
      throw ArgumentError('attestation event requires a non-empty "type"');
    }
    final ev = AttestationEvent(
      sequence: _sequence,
      stage: _stage,
      type: type,
      payload: Map<String, Object?>.unmodifiable(event),
    );
    final jcs = JcsCanonicalizer.canonicalize(ev.toJson());
    final sig = await _signer.sign(utf8.encode(jcs));
    await _rollup.appendLeaf(utf8.encode(jcs));
    final rootHex = await _rollup.rootHex();
    _entries.add(SealedLedgerEntry(
      event: ev,
      jcsPayload: jcs,
      signature: sig.bytes,
      publicKey: await _signer.publicKeyBytes(),
      merkleRootAfter: rootHex,
    ));
    _sequence++;
  }

  /// Replay every canonicalized leaf and confirm the stored root commits.
  Future<bool> verifyLedgerIntegrity() async {
    final replay = MerkleRollup();
    for (final e in _entries) {
      await replay.appendLeaf(utf8.encode(e.jcsPayload));
    }
    return (await replay.rootHex()) == (await _rollup.rootHex());
  }

  /// Cryptographically verify a single event's Ed25519 signature.
  Future<bool> verifyEntrySignature(SealedLedgerEntry entry) async {
    final pub = SimplePublicKey(entry.publicKey, type: KeyPairType.ed25519);
    return Ed25519().verify(utf8.encode(entry.jcsPayload),
        signature: Signature(entry.signature, publicKey: pub));
  }

  @override
  Future<String> currentMerkleRootHex() => _rollup.rootHex();
}
