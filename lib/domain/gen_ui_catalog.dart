import 'dart:convert';
import 'dart:io';

const int genUiMaxItems = 32;
const int genUiMaxPayloadBytes = 65536;
final RegExp _controlCharRegex = RegExp(r'[\x00-\x1f\x7f]');

class UriValidationResult {
  final bool valid;
  final String? normalizedUri;
  final String? reason;

  const UriValidationResult({required this.valid, this.normalizedUri, this.reason});
}

class GenUiValidationResult {
  final List<Map<String, dynamic>> trustedCards;
  final List<String> rejectedReasons;

  const GenUiValidationResult({
    this.trustedCards = const [],
    this.rejectedReasons = const [],
  });
}

bool _isPrivateOrReservedHost(String hostname) {
  var clean = hostname.trim().toLowerCase();
  while (clean.endsWith('.')) {
    clean = clean.substring(0, clean.length - 1);
  }
  if (clean == 'localhost' ||
      clean == 'localhost.localdomain' ||
      clean == 'metadata.google.internal' ||
      clean.endsWith('.local') ||
      clean.endsWith('.internal')) {
    return true;
  }
  final unbracketed =
      clean.startsWith('[') && clean.endsWith(']') ? clean.substring(1, clean.length - 1) : clean;
  final addr = InternetAddress.tryParse(unbracketed);
  if (addr == null) return false;
  if (addr.isLoopback || addr.isLinkLocal || addr.isMulticast) return true;

  if (addr.type == InternetAddressType.IPv4) {
    final b = addr.rawAddress;
    final a = b[0];
    final second = b[1];
    if (a == 10 || a == 127 || a == 0) return true;
    if (a == 169 && second == 254) return true;
    if (a == 172 && second >= 16 && second <= 31) return true;
    if (a == 192 && second == 168) return true;
    if (a == 100 && second >= 64 && second <= 127) return true;
  } else if (addr.type == InternetAddressType.IPv6) {
    final lower = unbracketed.toLowerCase();
    if (lower == '::1' ||
        lower == '::' ||
        lower.startsWith('fc') ||
        lower.startsWith('fd') ||
        lower.startsWith('fe80') ||
        lower.startsWith('::ffff:')) {
      return true;
    }
  }
  return false;
}

UriValidationResult validateSafeUri(
  dynamic rawUri, {
  bool allowDataImages = false,
  Set<String>? allowedHosts,
}) {
  if (rawUri is! String) {
    return const UriValidationResult(valid: false, reason: 'URI must be a string.');
  }
  final trimmed = rawUri.trim();
  if (trimmed.isEmpty) {
    return const UriValidationResult(valid: false, reason: 'URI cannot be empty.');
  }
  if (trimmed.length > 2048) {
    return const UriValidationResult(valid: false, reason: 'URI exceeds max length.');
  }
  if (_controlCharRegex.hasMatch(trimmed) || trimmed.contains(r'\')) {
    return const UriValidationResult(
      valid: false,
      reason: 'URI contains control characters or backslashes.',
    );
  }

  var decoded = trimmed;
  for (var i = 0; i < 3; i++) {
    try {
      final candidate = Uri.decodeFull(decoded);
      if (candidate == decoded) break;
      decoded = candidate;
    } catch (_) {
      break;
    }
  }

  final compactLower = decoded.replaceAll(RegExp(r'[\s\x00-\x1f]+'), '').toLowerCase();
  if (compactLower.startsWith('javascript:') ||
      compactLower.startsWith('vbscript:') ||
      compactLower.startsWith('file:')) {
    return const UriValidationResult(valid: false, reason: 'Blocked unsafe script/file URI.');
  }

  if (compactLower.startsWith('data:')) {
    if (allowDataImages &&
        RegExp(r'^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$').hasMatch(compactLower)) {
      return UriValidationResult(valid: true, normalizedUri: trimmed);
    }
    return const UriValidationResult(valid: false, reason: 'Blocked data: URI payload.');
  }

  final parsed = Uri.tryParse(trimmed);
  if (parsed == null || !parsed.hasScheme) {
    return const UriValidationResult(valid: false, reason: 'Malformed URI syntax.');
  }
  final scheme = parsed.scheme.toLowerCase();
  if (scheme != 'https') {
    return UriValidationResult(valid: false, reason: 'Disallowed URI scheme "$scheme"; https required.');
  }
  if (parsed.userInfo.isNotEmpty) {
    return const UriValidationResult(
      valid: false,
      reason: 'Embedded credentials in URI userinfo are forbidden.',
    );
  }
  if (parsed.host.isEmpty || _isPrivateOrReservedHost(parsed.host)) {
    return UriValidationResult(valid: false, reason: 'Blocked restricted host "${parsed.host}".');
  }
  if (allowedHosts != null && !allowedHosts.contains(parsed.host.toLowerCase())) {
    return UriValidationResult(valid: false, reason: 'Host "${parsed.host}" is not allowlisted.');
  }
  return UriValidationResult(valid: true, normalizedUri: trimmed);
}

String _sanitizeText(dynamic value, int maxLen) {
  if (value is! String) return '';
  final cleaned = value
      .replaceAll(_controlCharRegex, '')
      .replaceAll('<', '')
      .replaceAll('>', '')
      .trim();
  return cleaned.length > maxLen ? cleaned.substring(0, maxLen) : cleaned;
}

GenUiValidationResult validateGenUiPayload(dynamic raw) {
  final trustedCards = <Map<String, dynamic>>[];
  final rejectedReasons = <String>[];

  try {
    final encoded = utf8.encode(jsonEncode(raw));
    if (encoded.length > genUiMaxPayloadBytes) {
      rejectedReasons.add('GenUI payload exceeds $genUiMaxPayloadBytes byte limit.');
      return GenUiValidationResult(trustedCards: trustedCards, rejectedReasons: rejectedReasons);
    }
  } catch (_) {
    rejectedReasons.add('GenUI payload could not be safely measured.');
    return GenUiValidationResult(trustedCards: trustedCards, rejectedReasons: rejectedReasons);
  }

  final rawList = raw is List ? raw : (raw is Map ? [raw] : const <dynamic>[]);
  if (rawList.isEmpty) {
    rejectedReasons.add('Payload must be a JSON object or array of trusted catalog widgets.');
    return GenUiValidationResult(trustedCards: trustedCards, rejectedReasons: rejectedReasons);
  }

  var items = rawList;
  if (items.length > genUiMaxItems) {
    rejectedReasons.add('GenUI payload exceeds $genUiMaxItems widget limit.');
    items = items.sublist(0, genUiMaxItems);
  }

  for (var i = 0; i < items.length; i++) {
    final item = items[i];
    if (item is! Map) {
      rejectedReasons.add('Item #$i is not an object.');
      continue;
    }

    final rawRef = item['referenceUrl'] ?? item['evidenceUri'];
    String? safeUrl;
    if (rawRef != null) {
      final uriRes = validateSafeUri(rawRef);
      if (!uriRes.valid) {
        rejectedReasons.add('Item #$i unsafe URI blocked: ${uriRes.reason}');
        continue;
      }
      safeUrl = uriRes.normalizedUri;
    }

    final type = item['type'];
    if (type == 'CaseSummaryCard') {
      final title = _sanitizeText(item['title'], 100);
      final subtitle = _sanitizeText(item['subtitle'], 240);
      final rec = _sanitizeText(item['recommendedAction'], 160);
      final rawRisk = item['riskLevel'];
      final risk = (rawRisk == 'Nominal' || rawRisk == 'Elevated' || rawRisk == 'Critical')
          ? rawRisk
          : 'Elevated';
      if (title.isEmpty || subtitle.isEmpty) {
        rejectedReasons.add('CaseSummaryCard #$i missing title or subtitle.');
      } else {
        trustedCards.add({
          'type': 'CaseSummaryCard',
          'title': title,
          'subtitle': subtitle,
          'riskLevel': risk,
          'recommendedAction': rec.isEmpty ? 'Inspect active dialogue choices.' : rec,
          if (safeUrl != null) 'referenceUrl': safeUrl,
        });
      }
    } else if (type == 'EvidenceSpotlight') {
      final clueTitle = _sanitizeText(item['clueTitle'], 100);
      final category = _sanitizeText(item['category'], 50);
      final note = _sanitizeText(item['cryptographicNote'], 240);
      if (clueTitle.isEmpty || note.isEmpty) {
        rejectedReasons.add('EvidenceSpotlight #$i missing clueTitle or cryptographicNote.');
      } else {
        trustedCards.add({
          'type': 'EvidenceSpotlight',
          'clueTitle': clueTitle,
          'category': category.isEmpty ? 'Cryptographic' : category,
          'cryptographicNote': note,
          if (safeUrl != null) 'referenceUrl': safeUrl,
        });
      }
    } else if (type == 'TimelineBeat') {
      final ts = _sanitizeText(item['timestamp'], 24);
      final actor = _sanitizeText(item['actor'], 80);
      final summary = _sanitizeText(item['eventSummary'], 240);
      if (actor.isEmpty || summary.isEmpty) {
        rejectedReasons.add('TimelineBeat #$i missing actor or eventSummary.');
      } else {
        trustedCards.add({
          'type': 'TimelineBeat',
          'timestamp': ts.isEmpty ? '00:00' : ts,
          'actor': actor,
          'eventSummary': summary,
          if (safeUrl != null) 'referenceUrl': safeUrl,
        });
      }
    } else if (type == 'SuspectDossier') {
      final name = _sanitizeText(item['name'], 80);
      final role = _sanitizeText(item['role'], 80);
      final obs = _sanitizeText(item['keyObservation'], 240);
      final rawAlibi = item['alibiStatus'];
      final alibi =
          (rawAlibi == 'Verified' || rawAlibi == 'Unverified' || rawAlibi == 'Contradicted')
              ? rawAlibi
              : 'Unverified';
      if (name.isEmpty || obs.isEmpty) {
        rejectedReasons.add('SuspectDossier #$i missing name or keyObservation.');
      } else {
        trustedCards.add({
          'type': 'SuspectDossier',
          'name': name,
          'role': role.isEmpty ? 'Witness' : role,
          'alibiStatus': alibi,
          'keyObservation': obs,
          if (safeUrl != null) 'referenceUrl': safeUrl,
        });
      }
    } else {
      rejectedReasons.add('Blocked untrusted widget type "$type".');
    }
  }

  return GenUiValidationResult(trustedCards: trustedCards, rejectedReasons: rejectedReasons);
}
