import 'dart:convert';
import 'dart:typed_data';
import 'package:cryptography/cryptography.dart';

/// Domain-separated Merkle tree rollup (RFC 6962-style prefixes):
///   leaf   = SHA-256(0x00 || data)
///   node   = SHA-256(0x01 || left || right)
/// Leaves are fed in append order; the root commits to the entire history.
class MerkleRollup {
  final _sha = Sha256();
  final List<Uint8List> _leafDigests = [];

  int get leafCount => _leafDigests.length;

  Future<void> appendLeaf(Uint8List data) async {
    final prefixed = Uint8List(1 + data.length)
      ..[0] = 0x00
      ..setRange(1, 1 + data.length, data);
    _leafDigests.add(Uint8List.fromList(await _sha.hash(prefixed).then((h) => h.bytes)));
  }

  Future<Uint8List> root() async {
    if (_leafDigests.isEmpty) {
      return Uint8List.fromList(await _sha.hash(const []).then((h) => h.bytes));
    }
    var level = _leafDigests.toList();
    while (level.length > 1) {
      final next = <Uint8List>[];
      for (var i = 0; i < level.length; i += 2) {
        final left = level[i];
        final right = (i + 1 < level.length) ? level[i + 1] : level[i];
        final node = Uint8List(1 + left.length + right.length)
          ..[0] = 0x01
          ..setRange(1, 1 + left.length, left)
          ..setRange(1 + left.length, 1 + left.length + right.length, right);
        next.add(Uint8List.fromList(await _sha.hash(node).then((h) => h.bytes)));
      }
      level = next;
    }
    return level.single;
  }

  Future<String> rootHex() async {
    final r = await root();
    return r.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  }

  static Uint8List utf8(String s) => Uint8List.fromList(utf8.encode(s));
}
