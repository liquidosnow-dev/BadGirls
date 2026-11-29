import hashlib
import json
import math
from typing import Any, Dict, List, Tuple

MAX_JCS_DEPTH = 64


def _reject_duplicate_keys(pairs: List[Tuple[str, Any]]) -> Dict[str, Any]:
    obj: Dict[str, Any] = {}
    for key, val in pairs:
        if key in obj:
            raise ValueError(f'Duplicate JSON key rejected by JCS parser: "{key}"')
        obj[key] = val
    return obj


def parse_json_no_duplicates(raw_json: str) -> Any:
    return json.loads(raw_json, object_pairs_hook=_reject_duplicate_keys)


def canonicalize_json(value: Any, _depth: int = 0) -> str:
    """RFC 8785 deterministic JSON serializer (UTF-16 code unit key ordering, zero whitespace)."""
    if _depth > MAX_JCS_DEPTH:
        raise ValueError(f"JCS canonicalization exceeded maximum depth ({MAX_JCS_DEPTH})")
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("RFC 8785 JCS cannot serialize NaN or Infinity.")
        if value == 0.0:
            return "0"
        if value.is_integer() and abs(value) < 1e21:
            return str(int(value))
        return repr(value).replace("e+", "e")
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, list):
        return "[" + ",".join(canonicalize_json(item, _depth + 1) for item in value) + "]"
    if isinstance(value, dict):
        sorted_keys = sorted(value.keys(), key=lambda k: str(k).encode("utf-16-be"))
        items = [
            f"{canonicalize_json(str(k), _depth + 1)}:{canonicalize_json(value[k], _depth + 1)}"
            for k in sorted_keys
        ]
        return "{" + ",".join(items) + "}"
    raise TypeError(f"Unsupported type for JCS canonicalization: {type(value)}")


def hash_leaf(canonical_payload: str) -> str:
    return hashlib.sha256(b"\x00" + canonical_payload.encode("utf-8")).hexdigest()


def _is_hex64(value: Any) -> bool:
    if not isinstance(value, str) or len(value) != 64:
        return False
    return all(c in "0123456789abcdefABCDEF" for c in value)


def hash_node(left_hex: str, right_hex: str) -> str:
    if not _is_hex64(left_hex) or not _is_hex64(right_hex):
        raise ValueError("Merkle node inputs must be 64-character hex SHA-256 digests.")
    return hashlib.sha256(
        b"\x01" + bytes.fromhex(left_hex) + bytes.fromhex(right_hex)
    ).hexdigest()


def build_merkle_tree(leaves: List[str]) -> Tuple[str, List[List[dict]]]:
    if not leaves:
        empty = hash_leaf("")
        return empty, []

    leaf_hashes = [hash_leaf(p) for p in leaves]
    levels: List[List[str]] = [leaf_hashes]
    current = leaf_hashes

    while len(current) > 1:
        next_level: List[str] = []
        for i in range(0, len(current), 2):
            left = current[i]
            right = current[i + 1] if i + 1 < len(current) else current[i]
            next_level.append(hash_node(left, right))
        levels.append(next_level)
        current = next_level

    proofs: List[List[dict]] = []
    for leaf_idx in range(len(leaves)):
        proof: List[dict] = []
        idx = leaf_idx
        for level in range(len(levels) - 1):
            nodes = levels[level]
            is_right = idx % 2 == 1
            sibling_idx = idx - 1 if is_right else (idx + 1 if idx + 1 < len(nodes) else idx)
            proof.append({
                "position": "left" if is_right else "right",
                "hash": nodes[sibling_idx],
            })
            idx //= 2
        proofs.append(proof)

    return current[0], proofs


def verify_merkle_inclusion(canonical_payload: str, proof: List[dict], expected_root: str) -> bool:
    if not _is_hex64(expected_root):
        return False
    computed = hash_leaf(canonical_payload)
    for step in proof:
        if not isinstance(step, dict) or not _is_hex64(step.get("hash")):
            return False
        pos = step.get("position")
        if pos == "left":
            computed = hash_node(step["hash"], computed)
        elif pos == "right":
            computed = hash_node(computed, step["hash"])
        else:
            return False
    return computed == expected_root.lower()
