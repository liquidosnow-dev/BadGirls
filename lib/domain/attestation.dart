import 'dart:convert';
import 'dart:typed_data';

const int maxJcsDepth = 64;
final RegExp _hex64Pattern = RegExp(r'^[a-fA-F0-9]{64}$');

class MerkleProofStep {
  final String position; // 'left' | 'right'
  final String hashHex;

  const MerkleProofStep({required this.position, required this.hashHex});
}

class MerkleTreeResult {
  final String rootHex;
  final List<List<MerkleProofStep>> proofs;

  const MerkleTreeResult({required this.rootHex, required this.proofs});
}

/// Validates raw JSON input has no duplicate object keys at any nesting depth before parsing.
dynamic parseJsonNoDuplicates(String rawJson) {
  var idx = 0;
  final len = rawJson.length;

  void skipWs() {
    while (idx < len) {
      final cu = rawJson.codeUnitAt(idx);
      if (cu == 0x20 || cu == 0x09 || cu == 0x0A || cu == 0x0D) {
        idx++;
      } else {
        break;
      }
    }
  }

  String parseString() {
    idx++; // skip opening '"'
    final buf = StringBuffer();
    while (idx < len) {
      final ch = rawJson[idx++];
      if (ch == '"') return buf.toString();
      if (ch == r'\') {
        if (idx >= len) throw const FormatException('Unterminated escape');
        final esc = rawJson[idx++];
        switch (esc) {
          case '"':
          case r'\':
          case '/':
            buf.write(esc);
            break;
          case 'b':
            buf.write('\b');
            break;
          case 'f':
            buf.write('\f');
            break;
          case 'n':
            buf.write('\n');
            break;
          case 'r':
            buf.write('\r');
            break;
          case 't':
            buf.write('\t');
            break;
          case 'u':
            if (idx + 4 > len) throw const FormatException('Invalid unicode escape');
            final code = int.parse(rawJson.substring(idx, idx + 4), radix: 16);
            idx += 4;
            buf.writeCharCode(code);
            break;
          default:
            throw FormatException('Unsupported JSON escape: $esc');
        }
      } else {
        buf.write(ch);
      }
    }
    throw const FormatException('Unterminated JSON string');
  }

  dynamic parseValue(int depth) {
    if (depth > maxJcsDepth) {
      throw const FormatException('JSON nesting depth exceeded');
    }
    skipWs();
    if (idx >= len) throw const FormatException('Unexpected end of JSON');
    final ch = rawJson[idx];
    if (ch == '{') {
      idx++;
      skipWs();
      final out = <String, dynamic>{};
      if (idx < len && rawJson[idx] == '}') {
        idx++;
        return out;
      }
      while (true) {
        skipWs();
        if (idx >= len || rawJson[idx] != '"') {
          throw const FormatException('Expected object string key');
        }
        final key = parseString();
        if (out.containsKey(key)) {
          throw FormatException('Duplicate JSON key rejected by JCS parser: "$key"');
        }
        skipWs();
        if (idx >= len || rawJson[idx] != ':') {
          throw const FormatException('Expected ":" in object');
        }
        idx++;
        out[key] = parseValue(depth + 1);
        skipWs();
        if (idx < len && rawJson[idx] == ',') {
          idx++;
          continue;
        }
        if (idx < len && rawJson[idx] == '}') {
          idx++;
          return out;
        }
        throw const FormatException('Expected "," or "}" in object');
      }
    }
    if (ch == '[') {
      idx++;
      skipWs();
      final arr = <dynamic>[];
      if (idx < len && rawJson[idx] == ']') {
        idx++;
        return arr;
      }
      while (true) {
        arr.add(parseValue(depth + 1));
        skipWs();
        if (idx < len && rawJson[idx] == ',') {
          idx++;
          continue;
        }
        if (idx < len && rawJson[idx] == ']') {
          idx++;
          return arr;
        }
        throw const FormatException('Expected "," or "]" in array');
      }
    }
    if (ch == '"') return parseString();
    final start = idx;
    while (idx < len && !' \t\r\n,}]'.contains(rawJson[idx])) {
      idx++;
    }
    return jsonDecode(rawJson.substring(start, idx));
  }

  final parsed = parseValue(0);
  skipWs();
  if (idx != len) {
    throw const FormatException('Trailing characters after JSON payload');
  }
  return parsed;
}

String canonicalizeJson(dynamic value, [int depth = 0]) {
  if (depth > maxJcsDepth) {
    throw ArgumentError('JCS canonicalization exceeded maximum depth ($maxJcsDepth)');
  }
  if (value == null) return 'null';
  if (value is bool) return value ? 'true' : 'false';
  if (value is int) return value.toString();
  if (value is double) {
    if (!value.isFinite) {
      throw ArgumentError('Non-finite numbers (NaN/Infinity) are forbidden in RFC 8785 JCS.');
    }
    if (value == 0.0) return '0';
    if (value == value.truncateToDouble() && value.abs() < 1e21) {
      return value.toInt().toString();
    }
    return jsonEncode(value);
  }
  if (value is String) {
    return jsonEncode(value);
  }
  if (value is List) {
    return '[${value.map((e) => canonicalizeJson(e, depth + 1)).join(',')}]';
  }
  if (value is Map) {
    final keys = value.keys.map((k) => k.toString()).toList()
      ..sort((a, b) => a.compareTo(b)); // Dart String.compareTo compares UTF-16 code units
    final parts = keys.map((k) {
      final rawVal = value.containsKey(k) ? value[k] : null;
      return '${jsonEncode(k)}:${canonicalizeJson(rawVal, depth + 1)}';
    }).join(',');
    return '{$parts}';
  }
  throw ArgumentError('Unsupported type for JCS canonicalization: ${value.runtimeType}');
}

String _toCanonicalLeafString(dynamic item) {
  if (item is String && item.startsWith('{')) {
    return item;
  }
  return canonicalizeJson(item);
}

Uint8List _hashLeafBytes(String canonicalPayload) {
  final payloadBytes = utf8.encode(canonicalPayload);
  final prefixed = Uint8List(1 + payloadBytes.length);
  prefixed[0] = 0x00;
  prefixed.setRange(1, prefixed.length, payloadBytes);
  return _sha256(prefixed);
}

Uint8List _hashNodeBytes(Uint8List left, Uint8List right) {
  final combined = Uint8List(1 + left.length + right.length);
  combined[0] = 0x01;
  combined.setRange(1, 1 + left.length, left);
  combined.setRange(1 + left.length, combined.length, right);
  return _sha256(combined);
}

MerkleTreeResult buildMerkleTree(List<dynamic> leaves) {
  if (leaves.isEmpty) {
    return MerkleTreeResult(
      rootHex: _bytesToHex(_sha256(Uint8List.fromList(const [0x00]))),
      proofs: const [],
    );
  }

  var level = leaves.map((item) => _hashLeafBytes(_toCanonicalLeafString(item))).toList();
  final levels = <List<Uint8List>>[level];

  while (level.length > 1) {
    final nextLevel = <Uint8List>[];
    for (var i = 0; i < level.length; i += 2) {
      final left = level[i];
      final right = i + 1 < level.length ? level[i + 1] : level[i];
      nextLevel.add(_hashNodeBytes(left, right));
    }
    levels.add(nextLevel);
    level = nextLevel;
  }

  final proofs = <List<MerkleProofStep>>[];
  for (var leafIdx = 0; leafIdx < leaves.length; leafIdx++) {
    final proof = <MerkleProofStep>[];
    var idx = leafIdx;
    for (var lvl = 0; lvl < levels.length - 1; lvl++) {
      final nodes = levels[lvl];
      final isRight = idx % 2 == 1;
      final siblingIdx = isRight ? idx - 1 : (idx + 1 < nodes.length ? idx + 1 : idx);
      proof.add(MerkleProofStep(
        position: isRight ? 'left' : 'right',
        hashHex: _bytesToHex(nodes[siblingIdx]),
      ));
      idx ~/= 2;
    }
    proofs.add(proof);
  }

  return MerkleTreeResult(rootHex: _bytesToHex(level[0]), proofs: proofs);
}

bool verifyMerkleInclusion(
  dynamic leaf,
  List<MerkleProofStep> proof,
  String expectedRootHex,
) {
  if (!_hex64Pattern.hasMatch(expectedRootHex)) {
    return false;
  }
  var cur = _hashLeafBytes(_toCanonicalLeafString(leaf));
  for (final step in proof) {
    if (!_hex64Pattern.hasMatch(step.hashHex)) {
      return false;
    }
    final sibling = _hexToBytes(step.hashHex);
    if (step.position == 'left') {
      cur = _hashNodeBytes(sibling, cur);
    } else if (step.position == 'right') {
      cur = _hashNodeBytes(cur, sibling);
    } else {
      return false;
    }
  }
  return _bytesToHex(cur) == expectedRootHex.toLowerCase();
}

String _bytesToHex(Uint8List bytes) {
  final buf = StringBuffer();
  for (final b in bytes) {
    buf.write(b.toRadixString(16).padLeft(2, '0'));
  }
  return buf.toString();
}

Uint8List _hexToBytes(String hex) {
  final out = Uint8List(hex.length ~/ 2);
  for (var i = 0; i < hex.length; i += 2) {
    out[i ~/ 2] = int.parse(hex.substring(i, i + 2), radix: 16);
  }
  return out;
}

const List<int> _sha256K = <int>[
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

Uint8List _sha256(Uint8List data) {
  final h = Uint32List.fromList(const <int>[
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  final bitLen = data.length * 8;
  final paddedLen = ((data.length + 9 + 63) ~/ 64) * 64;
  final padded = Uint8List(paddedLen);
  padded.setRange(0, data.length, data);
  padded[data.length] = 0x80;
  final bd = ByteData.sublistView(padded);
  bd.setUint32(paddedLen - 8, (bitLen ~/ 0x100000000) & 0xffffffff);
  bd.setUint32(paddedLen - 4, bitLen & 0xffffffff);

  final w = Uint32List(64);
  int rotr(int x, int n) => ((x >>> n) | (x << (32 - n))) & 0xffffffff;

  for (var offset = 0; offset < paddedLen; offset += 64) {
    for (var i = 0; i < 16; i++) {
      w[i] = bd.getUint32(offset + i * 4);
    }
    for (var i = 16; i < 64; i++) {
      final s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      final s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & 0xffffffff;
    }

    var a = h[0], b = h[1], c = h[2], d = h[3];
    var e = h[4], f = h[5], g = h[6], hh = h[7];

    for (var i = 0; i < 64; i++) {
      final S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      final ch = (e & f) ^ ((~e) & g);
      final temp1 = (hh + S1 + ch + _sha256K[i] + w[i]) & 0xffffffff;
      final S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      final maj = (a & b) ^ (a & c) ^ (b & c);
      final temp2 = (S0 + maj) & 0xffffffff;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) & 0xffffffff;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) & 0xffffffff;
    }

    h[0] = (h[0] + a) & 0xffffffff;
    h[1] = (h[1] + b) & 0xffffffff;
    h[2] = (h[2] + c) & 0xffffffff;
    h[3] = (h[3] + d) & 0xffffffff;
    h[4] = (h[4] + e) & 0xffffffff;
    h[5] = (h[5] + f) & 0xffffffff;
    h[6] = (h[6] + g) & 0xffffffff;
    h[7] = (h[7] + hh) & 0xffffffff;
  }

  final out = Uint8List(32);
  final outBd = ByteData.sublistView(out);
  for (var i = 0; i < 8; i++) {
    outBd.setUint32(i * 4, h[i]);
  }
  return out;
}
