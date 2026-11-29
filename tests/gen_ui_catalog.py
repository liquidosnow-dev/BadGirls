import ipaddress
import json
import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Tuple
from urllib.parse import unquote, urlparse

GENUI_MAX_ITEMS = 32
GENUI_MAX_PAYLOAD_BYTES = 65536
CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")


@dataclass
class UriValidationResult:
    valid: bool
    normalized_uri: Optional[str] = None
    reason: Optional[str] = None


@dataclass
class GenUiValidationResult:
    trusted_cards: List[Dict[str, Any]] = field(default_factory=list)
    rejected_reasons: List[str] = field(default_factory=list)


def _is_private_or_reserved_host(hostname: str) -> bool:
    clean = hostname.strip().lower().rstrip(".")
    if clean in ("localhost", "localhost.localdomain", "metadata.google.internal"):
        return True
    if clean.endswith(".local") or clean.endswith(".internal"):
        return True
    if re.match(r"^(?:127|10|0|192\.168|169\.254)\.", clean) or re.match(r"^172\.(?:1[6-9]|2[0-9]|3[0-1])\.", clean):
        return True
    unbracketed = clean[1:-1] if clean.startswith("[") and clean.endswith("]") else clean
    try:
        ip = ipaddress.ip_address(unbracketed)
        return (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        )
    except ValueError:
        return False


def validate_safe_uri(
    raw_uri: Any,
    *,
    allow_data_images: bool = False,
    allowed_hosts: Optional[Sequence[str]] = None,
) -> UriValidationResult:
    if not isinstance(raw_uri, str):
        return UriValidationResult(False, reason="URI must be a string.")
    trimmed = raw_uri.strip()
    if not trimmed:
        return UriValidationResult(False, reason="URI cannot be empty.")
    if len(trimmed) > 2048:
        return UriValidationResult(False, reason="URI exceeds max length of 2048 characters.")
    if CONTROL_CHAR_RE.search(trimmed) or "\\" in trimmed:
        return UriValidationResult(False, reason="URI contains control characters or backslashes.")

    decoded = trimmed
    for _ in range(3):
        candidate = unquote(decoded)
        if candidate == decoded:
            break
        decoded = candidate

    compact_lower = re.sub(r"[\s\x00-\x1f]+", "", decoded).lower()
    if (
        compact_lower.startswith("javascript:")
        or compact_lower.startswith("vbscript:")
        or compact_lower.startswith("file:")
    ):
        return UriValidationResult(False, reason="Blocked unsafe script/file URI scheme.")

    if compact_lower.startswith("data:"):
        if allow_data_images and re.match(
            r"^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$", compact_lower
        ):
            return UriValidationResult(True, normalized_uri=trimmed)
        return UriValidationResult(False, reason="Blocked data: URI payload.")

    try:
        parsed = urlparse(trimmed)
    except Exception:
        return UriValidationResult(False, reason="Malformed URI syntax.")

    if parsed.scheme.lower() != "https":
        return UriValidationResult(False, reason=f'Disallowed URI scheme "{parsed.scheme}"; https required.')
    if parsed.username or parsed.password:
        return UriValidationResult(False, reason="Embedded credentials in URI userinfo are forbidden.")
    hostname = parsed.hostname or ""
    if not hostname or _is_private_or_reserved_host(hostname):
        return UriValidationResult(False, reason=f'Blocked restricted or private host "{hostname}".')

    if allowed_hosts:
        allowed_set = {h.lower() for h in allowed_hosts}
        if hostname.lower() not in allowed_set:
            return UriValidationResult(False, reason=f'Host "{hostname}" is not in the allowlist.')

    return UriValidationResult(True, normalized_uri=trimmed)


def _sanitize_text(val: Any, max_len: int = 280) -> str:
    if not isinstance(val, str):
        return ""
    stripped = CONTROL_CHAR_RE.sub("", val)
    return stripped.replace("<", "").replace(">", "").strip()[:max_len]


def _extract_optional_safe_url(item: Dict[str, Any]) -> Tuple[Optional[str], Optional[str]]:
    raw_ref = item.get("referenceUrl") if item.get("referenceUrl") is not None else item.get("evidenceUri")
    if raw_ref is None:
        return None, None
    check = validate_safe_uri(raw_ref, allow_data_images=False)
    if not check.valid:
        return None, check.reason or "Unsafe reference URL rejected."
    return check.normalized_uri, None


def validate_genui_payload(raw: Any) -> GenUiValidationResult:
    result = GenUiValidationResult()
    try:
        serialized = json.dumps(raw)
        if len(serialized.encode("utf-8")) > GENUI_MAX_PAYLOAD_BYTES:
            result.rejected_reasons.append(f"GenUI payload exceeds {GENUI_MAX_PAYLOAD_BYTES} byte limit.")
            return result
    except Exception:
        result.rejected_reasons.append("GenUI payload could not be safely measured.")
        return result

    items = raw if isinstance(raw, list) else ([raw] if isinstance(raw, dict) else [])
    if not items:
        result.rejected_reasons.append("Payload must be a JSON object or array of trusted catalog widgets.")
        return result

    if len(items) > GENUI_MAX_ITEMS:
        result.rejected_reasons.append(f"GenUI payload exceeds {GENUI_MAX_ITEMS} widget limit.")
        items = items[:GENUI_MAX_ITEMS]

    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            result.rejected_reasons.append(f"Item #{idx} is not an object.")
            continue

        safe_url, uri_err = _extract_optional_safe_url(item)
        if uri_err:
            result.rejected_reasons.append(f"Item #{idx} unsafe URI blocked: {uri_err}")
            continue

        widget_type = item.get("type")
        if widget_type == "CaseSummaryCard":
            title = _sanitize_text(item.get("title"), 100)
            subtitle = _sanitize_text(item.get("subtitle"), 240)
            rec = _sanitize_text(item.get("recommendedAction"), 160) or "Inspect active dialogue choices."
            risk = item.get("riskLevel") if item.get("riskLevel") in ("Nominal", "Elevated", "Critical") else "Elevated"
            if not title or not subtitle:
                result.rejected_reasons.append(f"CaseSummaryCard #{idx} missing title or subtitle.")
            else:
                card: Dict[str, Any] = {
                    "type": "CaseSummaryCard",
                    "title": title,
                    "subtitle": subtitle,
                    "riskLevel": risk,
                    "recommendedAction": rec,
                }
                if safe_url:
                    card["referenceUrl"] = safe_url
                result.trusted_cards.append(card)
        elif widget_type == "EvidenceSpotlight":
            clue_title = _sanitize_text(item.get("clueTitle"), 100)
            category = _sanitize_text(item.get("category"), 50) or "Cryptographic"
            note = _sanitize_text(item.get("cryptographicNote"), 240)
            if not clue_title or not note:
                result.rejected_reasons.append(f"EvidenceSpotlight #{idx} missing clueTitle or cryptographicNote.")
            else:
                card = {
                    "type": "EvidenceSpotlight",
                    "clueTitle": clue_title,
                    "category": category,
                    "cryptographicNote": note,
                }
                if safe_url:
                    card["referenceUrl"] = safe_url
                result.trusted_cards.append(card)
        elif widget_type == "TimelineBeat":
            ts = _sanitize_text(item.get("timestamp"), 24) or "00:00"
            actor = _sanitize_text(item.get("actor"), 80)
            summary = _sanitize_text(item.get("eventSummary"), 240)
            if not actor or not summary:
                result.rejected_reasons.append(f"TimelineBeat #{idx} missing actor or eventSummary.")
            else:
                card = {
                    "type": "TimelineBeat",
                    "timestamp": ts,
                    "actor": actor,
                    "eventSummary": summary,
                }
                if safe_url:
                    card["referenceUrl"] = safe_url
                result.trusted_cards.append(card)
        elif widget_type == "SuspectDossier":
            name = _sanitize_text(item.get("name"), 80)
            role = _sanitize_text(item.get("role"), 80) or "Witness"
            obs = _sanitize_text(item.get("keyObservation"), 240)
            alibi = item.get("alibiStatus") if item.get("alibiStatus") in ("Verified", "Unverified", "Contradicted") else "Unverified"
            if not name or not obs:
                result.rejected_reasons.append(f"SuspectDossier #{idx} missing name or keyObservation.")
            else:
                card = {
                    "type": "SuspectDossier",
                    "name": name,
                    "role": role,
                    "alibiStatus": alibi,
                    "keyObservation": obs,
                }
                if safe_url:
                    card["referenceUrl"] = safe_url
                result.trusted_cards.append(card)
        else:
            result.rejected_reasons.append(f'Blocked untrusted widget type "{widget_type}".')

    return result
