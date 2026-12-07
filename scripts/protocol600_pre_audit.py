#!/usr/bin/env python3
"""Fail-closed Protocol 600 pre-audit compliance check for CI.

This is the repository CI adapter for the protocol600-evidence-audit skill.
It validates evidence shape and provenance; it does not claim semantic or
production acceptance.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / "recovery/wave4/PROTOCOL600_PYTHON_RUST_MERKLE_VERIFICATION.md"
MANIFEST = ROOT / "protocol_600/CORPUS_MANIFEST_V1.json"
TAG = "liquidos-wave4-protocol600-evidence-rc1"
REQUIRED = [
    REPORT,
    MANIFEST,
    ROOT / "protocol_600/schemas/node_v1.schema.json",
    ROOT / "protocol600_deploy_align.py",
    ROOT / "python/attestation_fsm.py",
    ROOT / "python/build_corpus_and_gate6.py",
    ROOT / "rust/gate6_verifier.rs",
    ROOT / "bin/gate6_verifier",
    ROOT / "crates/orchestrator/target/release/orchestrator_boot_guard",
]


def fail(message: str) -> None:
    print(f"::error::{message}")
    raise SystemExit(1)


def git(*args: str) -> str:
    result = subprocess.run(
        ["git", *args], cwd=ROOT, text=True, capture_output=True, check=False
    )
    if result.returncode:
        fail(f"git {' '.join(args)} failed: {result.stderr.strip()}")
    return result.stdout.strip()


def main() -> int:
    missing = [str(p.relative_to(ROOT)) for p in REQUIRED if not p.is_file()]
    if missing:
        fail("missing Protocol 600 audit inputs: " + ", ".join(missing))

    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    report = REPORT.read_text(encoding="utf-8")
    current_commit = git("rev-parse", "HEAD")

    verified_match = re.search(r"\*\*Verified commit:\*\* `([0-9a-f]{40})`", report)
    tag_match = re.search(r"\*\*Release tag:\*\* `([^`]+)`", report)
    if not verified_match or not tag_match:
        fail("report must contain a 40-character verified commit and release tag")
    verified_commit = verified_match.group(1)
    report_tag = tag_match.group(1)
    if report_tag != TAG:
        fail(f"report tag {report_tag!r} does not match required tag {TAG!r}")
    tag_commit = git("rev-parse", f"{TAG}^{{commit}}")
    if tag_commit != verified_commit:
        fail(f"tag {TAG} resolves to {tag_commit}, report claims {verified_commit}")
    ancestor = subprocess.run(
        ["git", "merge-base", "--is-ancestor", verified_commit, current_commit],
        cwd=ROOT,
        check=False,
    )
    if ancestor.returncode:
        fail(f"verified commit {verified_commit} is not an ancestor of HEAD {current_commit}")

    rows = []
    for line in report.splitlines():
        if line.startswith("| ") and re.match(r"^\| \d+ \| `P600-N\d+` \|", line):
            rows.append([cell.strip() for cell in line.strip("|").split("|")])
    expected_nodes = int(manifest["total_nodes"])
    if len(rows) != expected_nodes:
        fail(f"report has {len(rows)} node rows; manifest requires {expected_nodes}")
    if [int(row[0]) for row in rows] != list(range(expected_nodes)):
        fail("report node indices are not contiguous")
    if [row[1].strip("`") for row in rows] != [f"P600-N{i:03d}" for i in range(expected_nodes)]:
        fail("report node IDs are not contiguous P600-N000..P600-N599")
    if not all(row[2] == row[3] == row[4] for row in rows):
        fail("Python, Rust, and manifest leaf digests disagree")

    roots = re.findall(
        r"\*\*(?:Python|Rust|Manifest) Merkle root:\*\* `([0-9a-f]{64})`", report
    )
    manifest_root = manifest["merkle_root_sha256"]
    if len(roots) != 3 or len(set(roots)) != 1 or roots[0] != manifest_root:
        fail("report Merkle roots do not agree with the manifest root")
    if int(manifest["total_nodes"]) != 600 or int(manifest["total_dag_edges"]) != 1139:
        fail("manifest node/edge totals do not match the locked Protocol 600 contract")
    if "not semantic or production acceptance" not in report.lower():
        fail("report is missing the explicit non-production evidence boundary")
    if "enterprise production release remains blocked" not in report.lower():
        fail("report is missing the blocked production-release statement")

    print("Protocol 600 pre-audit compliance: PASS")
    print(f"HEAD={current_commit}")
    print(f"verified_commit={verified_commit}")
    print(f"tag={TAG}")
    print(f"nodes={manifest['total_nodes']} edges={manifest['total_dag_edges']}")
    print(f"merkle_root={manifest_root}")
    print("classification=local structural/cross-runtime evidence; semantic and production acceptance not established")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
