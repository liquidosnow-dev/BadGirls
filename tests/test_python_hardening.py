import concurrent.futures
import math
import random
import sqlite3
import sys
import tempfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import mercurysi_core as mc  # noqa: E402
from gen_ui_catalog import GENUI_MAX_ITEMS, validate_genui_payload, validate_safe_uri  # noqa: E402


def test_jcs_edge_cases_and_fuzz(seed: int = 20261129, iterations: int = 80) -> None:
    rng = random.Random(seed)
    # Non-finite floats must fail closed
    for bad in (float("nan"), float("inf"), float("-inf")):
        try:
            mc.canonicalize_json({"v": bad})
            raise AssertionError("Expected ValueError for non-finite float")
        except ValueError:
            pass

    # Excessive nesting depth must fail closed
    deep: dict = {}
    cursor = deep
    for _ in range(mc.MAX_JCS_DEPTH + 3):
        nxt: dict = {}
        cursor["k"] = nxt
        cursor = nxt
    try:
        mc.canonicalize_json(deep)
        raise AssertionError("Expected ValueError on JCS max nesting depth")
    except ValueError:
        pass

    # Seeded deterministic fuzz invariants: key permutation yields identical JCS & Merkle root
    for _ in range(iterations):
        keys = [f"k_{rng.randint(0, 999)}_{idx}" for idx in range(rng.randint(1, 8))]
        values = [rng.choice([0, -0.0, True, False, None, rng.randint(-10**9, 10**9), "é\ue000"]) for _ in keys]
        obj_a = {k: v for k, v in zip(keys, values)}
        shuffled = list(zip(keys, values))
        rng.shuffle(shuffled)
        obj_b = {k: v for k, v in shuffled}

        jcs_a = mc.canonicalize_json(obj_a)
        jcs_b = mc.canonicalize_json(obj_b)
        assert jcs_a == jcs_b
        root_a, _ = mc.build_merkle_tree([jcs_a, '{"seq":2}', '{"seq":3}'])
        root_b, _ = mc.build_merkle_tree([jcs_b, '{"seq":2}', '{"seq":3}'])
        assert root_a == root_b


def test_sqlite_wal_contention_and_interrupted_writes() -> None:
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = str(Path(tmpdir) / "wal_chaos.db")
        storage = mc.MercurysiStorage(db_file)
        assert storage.get_schema_version() == mc.SCHEMA_VERSION
        ok, status = storage.check_integrity()
        assert ok and status == "ok"

        # Interrupted write simulation: explicit exception rolls back SQLite transaction atomically
        try:
            with storage.conn:
                storage.conn.execute(
                    "INSERT INTO unlocked_clues (case_id, clue_id, unlocked_at) VALUES (?, ?, ?)",
                    ("case_tx", "clue_before_crash", 1000),
                )
                raise RuntimeError("Simulated power loss before commit")
        except RuntimeError:
            pass
        assert "clue_before_crash" not in storage.get_unlocked_clue_ids("case_tx")

        # Idempotent unlock + replay nonce deduplication
        storage.unlock_clue("case_tx", "clue_alpha", unlocked_at=5000)
        storage.unlock_clue("case_tx", "clue_alpha", unlocked_at=9999)
        row = storage.conn.execute(
            "SELECT unlocked_at FROM unlocked_clues WHERE case_id=? AND clue_id=?",
            ("case_tx", "clue_alpha"),
        ).fetchone()
        assert row and row[0] == 5000

        assert storage.record_nonce("nonce-1", 1000) is True
        assert storage.record_nonce("nonce-1", 1001) is False

        # Concurrent multi-worker WAL writes using separate connections to same WAL db
        def worker(worker_id: int) -> bool:
            worker_store = mc.MercurysiStorage(db_file)
            try:
                for step in range(8):
                    worker_store.save_progress(
                        mc.PlayerProgressRecord(
                            case_id=f"case_w_{worker_id}_{step}",
                            current_node_id="node_1",
                            updated_at=10_000 + step,
                        )
                    )
                    worker_store.append_choice(
                        f"case_w_{worker_id}_{step}", "node_1", f"c_{step}", "Inspect"
                    )
                return True
            finally:
                worker_store.close()

        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(worker, range(4)))
        assert all(results)
        ok_after, _ = storage.check_integrity()
        assert ok_after
        storage.close()


def test_keyring_rotation_and_replay_guard() -> None:
    ring = mc.AttestationKeyRing("k1", {"k1": "302a300506032b6570032100" + "aa" * 32})
    assert ring.resolve_public_key("k1") is not None
    ring.rotate_key("k2", "302a300506032b6570032100" + "bb" * 32, revoke_previous=True)
    assert ring.resolve_public_key("k1") is None
    assert ring.resolve_public_key("k2") is not None

    guard = mc.AttestationReplayGuard(max_skew_ms=300_000)
    ok1, _ = guard.check_and_record("n_1", 1_000_000, now_ms=1_000_050)
    ok_replay, _ = guard.check_and_record("n_1", 1_000_060, now_ms=1_000_100)
    ok_skew, _ = guard.check_and_record("n_2", 100_000, now_ms=1_000_000)
    assert ok1 is True
    assert ok_replay is False
    assert ok_skew is False


def test_genui_caps_and_uri_adversarial() -> None:
    oversized_list = [
        {"type": "TimelineBeat", "timestamp": "00:01", "actor": f"A{i}", "eventSummary": "ok"}
        for i in range(GENUI_MAX_ITEMS + 10)
    ]
    res = validate_genui_payload(oversized_list)
    assert len(res.trusted_cards) == GENUI_MAX_ITEMS
    assert any("limit" in r.lower() for r in res.rejected_reasons)

    # Control-char/backslashes/double-encoded schemes must fail closed
    for bad_uri in (
        "java%2573cript:alert(1)",
        "https://127.1/",
        "https://[::ffff:127.0.0.1]/admin",
        "https://metadata.google.internal/computeMetadata/v1/",
        "https://evil.com\\@good.com",
    ):
        assert validate_safe_uri(bad_uri).valid is False, f"Expected rejection for {bad_uri}"


if __name__ == "__main__":
    test_jcs_edge_cases_and_fuzz()
    test_sqlite_wal_contention_and_interrupted_writes()
    test_keyring_rotation_and_replay_guard()
    test_genui_caps_and_uri_adversarial()
    print("PYTHON HARDENING & WAL CHAOS TESTS PASSED")
