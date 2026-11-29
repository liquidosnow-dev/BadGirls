import hashlib
import ipaddress
import json
import math
import re
import sqlite3
import time
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Literal, Optional, Set, Tuple, TypeVar

try:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import (
        Ed25519PrivateKey,
        Ed25519PublicKey,
    )
    _CRYPTOGRAPHY_AVAILABLE = True
except ImportError:  # pragma: no cover - optional runtime dependency guard
    serialization = None  # type: ignore[assignment]
    Ed25519PrivateKey = None  # type: ignore[assignment,misc]
    Ed25519PublicKey = None  # type: ignore[assignment,misc]
    _CRYPTOGRAPHY_AVAILABLE = False

_T = TypeVar("_T")

MAX_JCS_DEPTH = 64
SCHEMA_VERSION = 2
HEX64_RE = re.compile(r"^[a-fA-F0-9]{64}$")
HEX128_RE = re.compile(r"^[a-fA-F0-9]{128}$")
SPKI_PREFIX_HEX = "302a300506032b6570032100"


# --- 1. Canonical Domain Models ---
@dataclass(frozen=True)
class ChoiceEntity:
    choice_id: str
    label: str
    target_node_id: str
    required_clue_id: Optional[str] = None


@dataclass(frozen=True)
class ChoiceHistoryRecord:
    id: int
    case_id: str
    node_id: str
    choice_id: str
    choice_label: str
    chosen_at: int


@dataclass
class PlayerProgressRecord:
    case_id: str
    current_node_id: str
    updated_at: int
    ending_id: Optional[str] = None


@dataclass(frozen=True)
class MercurysiTeardownCard:
    target_label: str
    target_summary: str
    detected_engines: List[str]
    security_findings: List[str]
    recommended_actions: List[str]


# --- 2. SQLite Persistence (WAL + Migrations + Contention Retry + Integrity) ---
class MercurysiStorage:
    def __init__(self, db_path: str = "mercurysi_state.db") -> None:
        self.db_path = db_path
        self.conn = sqlite3.connect(db_path, check_same_thread=False, timeout=5.0)
        self.conn.execute("PRAGMA busy_timeout=5000")
        if db_path != ":memory:":
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA synchronous=FULL")
        else:
            self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.execute("PRAGMA foreign_keys=ON")
        self._migrate()

    def _run_with_lock_retry(self, fn: Callable[[], _T], max_attempts: int = 5) -> _T:
        delay_sec = 0.015
        for attempt in range(max_attempts):
            try:
                return fn()
            except sqlite3.OperationalError as exc:
                msg = str(exc).lower()
                if ("locked" in msg or "busy" in msg) and attempt < max_attempts - 1:
                    time.sleep(delay_sec)
                    delay_sec *= 2
                    continue
                raise
        raise sqlite3.OperationalError("Exceeded SQLite lock retry budget")

    def _migrate(self) -> None:
        def _apply() -> None:
            current_ver = int(self.conn.execute("PRAGMA user_version").fetchone()[0])
            with self.conn:
                self.conn.execute("""
                    CREATE TABLE IF NOT EXISTS player_progress (
                        case_id TEXT PRIMARY KEY,
                        current_node_id TEXT NOT NULL,
                        ending_id TEXT,
                        updated_at INTEGER NOT NULL
                    )
                """)
                self.conn.execute("""
                    CREATE TABLE IF NOT EXISTS unlocked_clues (
                        case_id TEXT NOT NULL,
                        clue_id TEXT NOT NULL,
                        unlocked_at INTEGER NOT NULL,
                        PRIMARY KEY (case_id, clue_id)
                    )
                """)
                self.conn.execute("""
                    CREATE TABLE IF NOT EXISTS choice_history (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        case_id TEXT NOT NULL,
                        node_id TEXT NOT NULL,
                        choice_id TEXT NOT NULL,
                        choice_label TEXT NOT NULL,
                        chosen_at INTEGER NOT NULL
                    )
                """)
                if current_ver < 2:
                    self.conn.execute("""
                        CREATE TABLE IF NOT EXISTS attestation_nonces (
                            nonce TEXT PRIMARY KEY,
                            seen_at_ms INTEGER NOT NULL
                        )
                    """)
                    self.conn.execute(
                        "CREATE INDEX IF NOT EXISTS idx_choice_history_case ON choice_history(case_id, id)"
                    )
                    self.conn.execute(f"PRAGMA user_version={SCHEMA_VERSION}")

        self._run_with_lock_retry(_apply)

    def get_schema_version(self) -> int:
        return int(self.conn.execute("PRAGMA user_version").fetchone()[0])

    def check_integrity(self) -> Tuple[bool, str]:
        row = self.conn.execute("PRAGMA integrity_check").fetchone()
        status = str(row[0]) if row else "unknown"
        return (status.lower() == "ok"), status

    def get_progress(self, case_id: str) -> Optional[PlayerProgressRecord]:
        row = self.conn.execute(
            "SELECT case_id, current_node_id, updated_at, ending_id FROM player_progress WHERE case_id = ?",
            (case_id,),
        ).fetchone()
        return PlayerProgressRecord(*row) if row else None

    def save_progress(self, record: PlayerProgressRecord) -> None:
        def _op() -> None:
            with self.conn:
                self.conn.execute(
                    """
                    INSERT INTO player_progress (case_id, current_node_id, ending_id, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(case_id) DO UPDATE SET
                        current_node_id = excluded.current_node_id,
                        ending_id = excluded.ending_id,
                        updated_at = excluded.updated_at
                    """,
                    (record.case_id, record.current_node_id, record.ending_id, record.updated_at),
                )

        self._run_with_lock_retry(_op)

    def get_unlocked_clue_ids(self, case_id: str) -> Set[str]:
        rows = self.conn.execute(
            "SELECT clue_id FROM unlocked_clues WHERE case_id = ?", (case_id,)
        ).fetchall()
        return {r[0] for r in rows}

    def unlock_clue(self, case_id: str, clue_id: str, unlocked_at: Optional[int] = None) -> None:
        ts = unlocked_at if unlocked_at is not None else int(time.time() * 1000)

        def _op() -> None:
            with self.conn:
                # Preserve original discovery timestamp for idempotent repeated calls
                self.conn.execute(
                    """
                    INSERT INTO unlocked_clues (case_id, clue_id, unlocked_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(case_id, clue_id) DO NOTHING
                    """,
                    (case_id, clue_id, ts),
                )

        self._run_with_lock_retry(_op)

    def append_choice(self, case_id: str, node_id: str, choice_id: str, label: str) -> ChoiceHistoryRecord:
        ts = int(time.time() * 1000)

        def _op() -> ChoiceHistoryRecord:
            with self.conn:
                cur = self.conn.execute(
                    "INSERT INTO choice_history (case_id, node_id, choice_id, choice_label, chosen_at) VALUES (?, ?, ?, ?, ?)",
                    (case_id, node_id, choice_id, label, ts),
                )
                return ChoiceHistoryRecord(int(cur.lastrowid or 0), case_id, node_id, choice_id, label, ts)

        return self._run_with_lock_retry(_op)

    def record_nonce(self, nonce: str, seen_at_ms: Optional[int] = None) -> bool:
        """Returns True if fresh and recorded, False on replay duplicate."""
        clean = nonce.strip()
        if not clean:
            return False
        ts = seen_at_ms if seen_at_ms is not None else int(time.time() * 1000)

        def _op() -> bool:
            with self.conn:
                cur = self.conn.execute(
                    "INSERT OR IGNORE INTO attestation_nonces (nonce, seen_at_ms) VALUES (?, ?)",
                    (clean, ts),
                )
                return cur.rowcount == 1

        return self._run_with_lock_retry(_op)

    @staticmethod
    def is_choice_enabled(choice: ChoiceEntity, unlocked_ids: Set[str]) -> bool:
        return choice.required_clue_id is None or choice.required_clue_id in unlocked_ids

    def close(self) -> None:
        self.conn.close()


# --- 3. RFC 8785 JCS & 0x00/0x01 Merkle Tree ---
def _no_duplicate_keys_hook(pairs: List[Tuple[str, Any]]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for key, val in pairs:
        if key in out:
            raise ValueError(f'Duplicate JSON key rejected by JCS parser: "{key}"')
        out[key] = val
    return out


def parse_json_no_duplicates(raw_json: str) -> Any:
    return json.loads(raw_json, object_pairs_hook=_no_duplicate_keys_hook)


def canonicalize_json(value: Any, _depth: int = 0) -> str:
    if _depth > MAX_JCS_DEPTH:
        raise ValueError(f"JCS canonicalization exceeded maximum nesting depth ({MAX_JCS_DEPTH})")
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Non-finite float forbidden in RFC 8785 JCS")
        if value == 0.0:
            return "0"
        if value.is_integer() and abs(value) < 1e21:
            return str(int(value))
        return repr(value).replace("e+", "e")
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonicalize_json(i, _depth + 1) for i in value) + "]"
    if isinstance(value, dict):
        keys = sorted(value.keys(), key=lambda k: str(k).encode("utf-16-be"))
        return (
            "{"
            + ",".join(
                f"{canonicalize_json(str(k), _depth + 1)}:{canonicalize_json(value[k], _depth + 1)}"
                for k in keys
            )
            + "}"
        )
    raise TypeError(f"Unsupported JCS type: {type(value)}")


@dataclass(frozen=True)
class MerkleProofStep:
    position: Literal["left", "right"]
    hash_hex: str


def build_merkle_tree(items: List[Any]) -> Tuple[str, List[List[MerkleProofStep]]]:
    if not items:
        return hashlib.sha256(b"\x00").hexdigest(), []

    level = [
        hashlib.sha256(
            b"\x00"
            + (x if isinstance(x, str) and x.startswith("{") else canonicalize_json(x)).encode("utf-8")
        ).digest()
        for x in items
    ]
    proofs: List[List[MerkleProofStep]] = [[] for _ in items]
    indices = list(range(len(items)))

    while len(level) > 1:
        next_level: List[bytes] = []
        for i in range(0, len(level), 2):
            left = level[i]
            right = level[i + 1] if i + 1 < len(level) else left
            next_level.append(hashlib.sha256(b"\x01" + left + right).digest())
            for leaf_idx, pos in enumerate(indices):
                if pos == i:
                    proofs[leaf_idx].append(MerkleProofStep("right", right.hex()))
                elif pos == i + 1:
                    proofs[leaf_idx].append(MerkleProofStep("left", left.hex()))
        indices = [p // 2 for p in indices]
        level = next_level

    return level[0].hex(), proofs


def verify_merkle_inclusion(item: Any, proof: List[MerkleProofStep], expected_root_hex: str) -> bool:
    if not isinstance(expected_root_hex, str) or not HEX64_RE.match(expected_root_hex):
        return False
    payload_str = item if isinstance(item, str) and item.startswith("{") else canonicalize_json(item)
    cur = hashlib.sha256(b"\x00" + payload_str.encode("utf-8")).digest()
    for step in proof:
        if not HEX64_RE.match(step.hash_hex):
            return False
        sib = bytes.fromhex(step.hash_hex)
        if step.position == "left":
            cur = hashlib.sha256(b"\x01" + sib + cur).digest()
        elif step.position == "right":
            cur = hashlib.sha256(b"\x01" + cur + sib).digest()
        else:
            return False
    return cur.hex() == expected_root_hex.lower()


# --- 4. Ed25519 Attestation Signer, KeyRing Rotation & Replay Guard ---
class AttestationKeyRing:
    def __init__(self, active_key_id: str, keys: Dict[str, str], revoked_ids: Optional[Set[str]] = None) -> None:
        self.active_key_id = active_key_id
        self.keys: Dict[str, str] = {k: v.strip().lower() for k, v in keys.items()}
        self.revoked_ids: Set[str] = set(revoked_ids or set())

    def resolve_public_key(self, key_id: str) -> Optional[str]:
        if key_id in self.revoked_ids:
            return None
        return self.keys.get(key_id)

    def revoke_key(self, key_id: str) -> None:
        self.revoked_ids.add(key_id)

    def rotate_key(self, new_key_id: str, spki_or_raw_hex: str, revoke_previous: bool = True) -> None:
        if revoke_previous and self.active_key_id and self.active_key_id != new_key_id:
            self.revoked_ids.add(self.active_key_id)
        self.keys[new_key_id] = spki_or_raw_hex.strip().lower()
        self.active_key_id = new_key_id


class AttestationReplayGuard:
    def __init__(self, max_skew_ms: int = 300_000, max_entries: int = 4096) -> None:
        self.max_skew_ms = max_skew_ms
        self.max_entries = max_entries
        self._seen: Dict[str, int] = {}

    def check_and_record(self, nonce: str, timestamp_ms: int, now_ms: Optional[int] = None) -> Tuple[bool, Optional[str]]:
        now = int(time.time() * 1000) if now_ms is None else now_ms
        clean_nonce = nonce.strip() if isinstance(nonce, str) else ""
        if not clean_nonce or len(clean_nonce) > 128:
            return False, "Missing or oversized nonce."
        if abs(now - timestamp_ms) > self.max_skew_ms:
            return False, "Attestation timestamp outside allowed clock-skew window."
        if clean_nonce in self._seen:
            return False, f'Replay nonce rejected: "{clean_nonce}" already consumed.'
        if len(self._seen) >= self.max_entries:
            oldest = next(iter(self._seen))
            self._seen.pop(oldest, None)
        self._seen[clean_nonce] = timestamp_ms
        return True, None


class MercurysiAttestor:
    SPKI_PREFIX = bytes.fromhex(SPKI_PREFIX_HEX)

    def __init__(self, seed_hex: Optional[str] = None) -> None:
        if not _CRYPTOGRAPHY_AVAILABLE:
            raise RuntimeError("Python 'cryptography' package is required for MercurysiAttestor.")
        if seed_hex:
            self._priv = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(seed_hex))
        else:
            self._priv = Ed25519PrivateKey.generate()
        self.public_key_spki_hex = self._priv.public_key().public_bytes(
            encoding=serialization.Encoding.DER,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        ).hex()

    def sign(self, payload_hash_hex: str, nonce: Optional[str] = None, timestamp_ms: Optional[int] = None) -> Dict[str, Any]:
        if not HEX64_RE.match(payload_hash_hex):
            raise ValueError("payloadHash must be 64 hex characters")
        msg = f"{payload_hash_hex}:{nonce}:{timestamp_ms or 0}" if nonce else payload_hash_hex
        sig = self._priv.sign(msg.encode("utf-8"))
        return {
            "signatureHex": sig.hex(),
            "publicKeyHex": self.public_key_spki_hex,
            "signedMessage": msg,
            "algorithm": "Ed25519",
        }

    @classmethod
    def verify(cls, signed_message: str, signature_hex: str, spki_public_key_hex: str) -> bool:
        if not _CRYPTOGRAPHY_AVAILABLE:
            raise RuntimeError("Python 'cryptography' package is required for MercurysiAttestor.")
        try:
            if not HEX128_RE.match(signature_hex.strip()):
                return False
            der = bytes.fromhex(spki_public_key_hex.strip())
            if len(der) == 44 and der.startswith(cls.SPKI_PREFIX):
                raw_pub = der[len(cls.SPKI_PREFIX):]
            elif len(der) == 32:
                raw_pub = der
            else:
                return False
            pub = Ed25519PublicKey.from_public_bytes(raw_pub)
            pub.verify(bytes.fromhex(signature_hex.strip()), signed_message.encode("utf-8"))
            return True
        except Exception:
            return False
