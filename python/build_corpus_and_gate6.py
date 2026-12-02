#!/usr/bin/env python3
"""
Standalone Protocol 600 Gate 6 Verifier Module (`python/build_corpus_and_gate6.py`)
"""

import hashlib
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

SCHEMA_VERSION = "1.0.0"
TOTAL_PLANES = 6
NODES_PER_PLANE = 100
TOTAL_NODES = TOTAL_PLANES * NODES_PER_PLANE


def jcs_canonical_bytes(obj: Any) -> bytes:
    return json.dumps(
        obj,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    ).encode("utf-8")


def compute_leaf_digest(node_payload: Dict[str, Any]) -> bytes:
    stripped = {k: v for k, v in node_payload.items() if k != "leaf_digest"}
    return hashlib.sha256(b"\x00" + jcs_canonical_bytes(stripped)).digest()


def compute_merkle_root(leaves: List[bytes]) -> bytes:
    if not leaves:
        raise ValueError("Cannot compute Merkle root of empty leaf list")
    level = list(leaves)
    while len(level) > 1:
        nxt: List[bytes] = []
        for i in range(0, len(level), 2):
            left = level[i]
            right = level[i + 1] if (i + 1) < len(level) else left
            nxt.append(hashlib.sha256(b"\x01" + left + right).digest())
        level = nxt
    return level[0]


def verify_gate_6(workspace: Path = Path(".")) -> Tuple[bool, Dict[str, Any]]:
    p600_dir = workspace / "protocol_600"
    corpus_dir = p600_dir / "corpus"
    schema_path = p600_dir / "schemas" / "node_v1.schema.json"
    manifest_path = p600_dir / "CORPUS_MANIFEST_V1.json"

    if not (p600_dir.is_dir() and corpus_dir.is_dir() and schema_path.is_file() and manifest_path.is_file()):
        return False, {"error": f"Missing protocol_600 artifacts under {workspace.resolve()}"}

    try:
        schema_obj = json.loads(schema_path.read_text(encoding="utf-8"))
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception as exc:
        return False, {"error": f"Corrupt schema or manifest JSON: {exc}"}

    expected_schema_sha = hashlib.sha256(jcs_canonical_bytes(schema_obj)).hexdigest()
    if manifest.get("schema_sha256") != expected_schema_sha:
        return False, {"error": "Schema SHA-256 mismatch against manifest"}

    manifest_leaves = manifest.get("leaf_digests")
    if not isinstance(manifest_leaves, list) or len(manifest_leaves) != TOTAL_NODES:
        return False, {"error": "Manifest leaf_digests cardinality != 600"}

    corpus_files = sorted(corpus_dir.glob("P600-N*.json"))
    if len(corpus_files) != TOTAL_NODES:
        return False, {"error": f"Expected 600 node files, found {len(corpus_files)}"}

    seen_ids = set()
    recomputed_leaves: List[bytes] = []
    total_edges = 0

    for idx in range(TOTAL_NODES):
        node_id = f"P600-N{idx:03d}"
        node_file = corpus_dir / f"{node_id}.json"
        if not node_file.is_file():
            return False, {"error": f"Missing corpus node {node_id}"}

        try:
            node = json.loads(node_file.read_text(encoding="utf-8"))
        except Exception as exc:
            return False, {"error": f"Invalid JSON in {node_id}: {exc}"}

        if node.get("schema_version") != SCHEMA_VERSION or node.get("node_id") != node_id:
            return False, {"error": f"Schema/ID drift in {node_id}"}

        deps = node.get("depends_on")
        if not isinstance(deps, list) or len(deps) != len(set(deps)):
            return False, {"error": f"Invalid depends_on list in {node_id}"}

        for dep in deps:
            if dep not in seen_ids:
                return False, {"error": f"Causal DAG violation: {node_id} -> {dep}"}
            total_edges += 1

        actual_raw = compute_leaf_digest(node)
        actual_hex = actual_raw.hex()
        if node.get("leaf_digest") != actual_hex or manifest_leaves[idx] != actual_hex:
            return False, {"error": f"Leaf digest tamper detected at {node_id}"}

        seen_ids.add(node_id)
        recomputed_leaves.append(actual_raw)

    recomputed_root = compute_merkle_root(recomputed_leaves).hex()
    if manifest.get("merkle_root_sha256") != recomputed_root:
        return False, {"error": "Binary Merkle root mismatch"}

    return True, {
        "gate": "GATE_6_PROTOCOL_600_CORPUS",
        "runtime": "PYTHON_3",
        "status": "PASS",
        "verified_nodes": TOTAL_NODES,
        "verified_dag_edges": total_edges,
        "schema_version": SCHEMA_VERSION,
        "schema_sha256": expected_schema_sha,
        "merkle_root_sha256": recomputed_root,
    }


if __name__ == "__main__":
    ws = Path(os.environ.get("P600_WORKSPACE", ".")).resolve()
    ok, report = verify_gate_6(ws)
    print(json.dumps(report, indent=2), file=sys.stdout if ok else sys.stderr)
    sys.exit(0 if ok else 1)