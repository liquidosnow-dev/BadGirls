/// RFC 8785 JSON Canonicalization Scheme (JCS) — pure Dart, no dependencies.
/// Produces a deterministic byte serialization of any JSON value tree so that
/// digests and signatures are stable across encoders and platforms.
class JcsCanonicalizer {
  const JcsCanonicalizer._();

  static String canonicalize(Object? value) {
    final buf = StringBuffer();
    _write(value, buf);
    return buf.toString();
  }

  static void _write(Object? v, StringBuffer buf) {
    if (v == null) {
      buf.write('null');
    } else if (v is bool) {
      buf.write(v ? 'true' : 'false');
    } else if (v is int) {
      buf.write(v.toString());
    } else if (v is double) {
      if (v.isNaN || v.isInfinite) {
        throw ArgumentError('JCS: non-finite double is not valid JSON');
      }
      buf.write(_formatDouble(v));
    } else if (v is num) {
      buf.write(v.toString());
    } else if (v is String) {
      _writeString(v, buf);
    } else if (v is List) {
      buf.write('[');
      for (var i = 0; i < v.length; i++) {
        if (i > 0) buf.write(',');
        _write(v[i], buf);
      }
      buf.write(']');
    } else if (v is Map) {
      final keys = v.keys.map((e) => e.toString()).toList()..sort();
      buf.write('{');
      for (var i = 0; i < keys.length; i++) {
        if (i > 0) buf.write(',');
        _writeString(keys[i], buf);
        buf.write(':');
        _write(v[keys[i]], buf);
      }
      buf.write('}');
    } else {
      throw ArgumentError('JCS: unsupported value type ${v.runtimeType}');
    }
  }

  static void _writeString(String s, StringBuffer buf) {
    buf.write('"');
    for (final unit in s.codeUnits) {
      switch (unit) {
        case 0x22: buf.write('\\"'); break;
        case 0x5C: buf.write('\\\\'); break;
        case 0x08: buf.write('\\b'); break;
        case 0x09: buf.write('\\t'); break;
        case 0x0A: buf.write('\\n'); break;
        case 0x0C: buf.write('\\f'); break;
        case 0x0D: buf.write('\\r'); break;
        default:
          if (unit < 0x20) {
            buf.write('\\u${unit.toRadixString(16).padLeft(4, '0')}');
          } else {
            buf.writeCharCode(unit);
          }
      }
    }
    buf.write('"');
  }

  /// ECMAScript Number::toString semantics approximation per RFC 8785 §3.2.2.3:
  /// shortest round-trip representation, with integral doubles rendered
  /// without a fraction and exponent form only when mandated by magnitude.
  static String _formatDouble(double v) {
    if (v == v.truncateToDouble() && v.abs() < 1e21) {
      return v.truncate().toString();
    }
    var s = v.toString();
    if (s.contains('e') || s.contains('E')) return s;
    return s;
  }
}
