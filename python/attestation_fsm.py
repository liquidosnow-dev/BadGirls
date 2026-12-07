#!/usr/bin/env python3
"""
Aligned Protocol 600 Attestation FSM & Gate 6 Transition Guard (`python/attestation_fsm.py`)
"""

import json
import os
import subprocess
import sys
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from typing import Any, Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_corpus_and_gate6 import SCHEMA_VERSION, TOTAL_NODES, verify_gate_6


class FsmStage(str, Enum):
    S0 = "S0"
    S1 = "S1"
    S2 = "S2"
    S3 = "S3"
    S4 = "S4"
    S5 = "S5"


class Gate6TransitionError(RuntimeError):
    """Raised when Gate 6 fails closed during an FSM transition."""


@dataclass(frozen=True)
class Gate6SealRecord:
    verified_nodes: int
    verified_dag_edges: int
    schema_version: str
    schema_sha256: str
    merkle_root_sha256: str
    rust_parity_verified: bool


@dataclass
class AttestationFSM:
    workspace: Path = field(default_factory=lambda: Path(os.environ.get("P600_WORKSPACE", ".")).resolve())
    stage: FsmStage = FsmStage.S0
    pinned_merkle_root: Optional[str] = field(
        default_factory=lambda: os.environ.get("P600_PINNED_MERKLE_ROOT")
    )
    seal_record: Optional[Gate6SealRecord] = None
    audit_log: List[Dict[str, Any]] = field(default_factory=list)

    @property
    def rust_verifier_bin(self) -> Path:
        return self.workspace / "bin" / "gate6_verifier"

    def _record_event(self, event: str, detail: Dict[str, Any]) -> None:
        self.audit_log.append({"stage": self.stage.value, "event": event, "detail": detail})

    def halt_and_rollback(self, reason: str) -> None:
        prev = self.stage
        self.seal_record = None
        self.stage = FsmStage.S0
        self._record_event(
            "HALT_AND_ROLLBACK",
            {"from_stage": prev.value, "to_stage": self.stage.value, "reason": reason},
        )

    def advance_linear(self, target: FsmStage) -> FsmStage:
        transitions = {
            FsmStage.S0: FsmStage.S1,
            FsmStage.S1: FsmStage.S2,
            FsmStage.S2: FsmStage.S3,
            FsmStage.S3: FsmStage.S4,
        }
        if transitions.get(self.stage) != target:
            self.halt_and_rollback(f"Invalid linear transition {self.stage.value} -> {target.value}")
            raise Gate6TransitionError(f"Invalid transition {self.stage.value} -> {target.value}")
        self.stage = target
        self._record_event("STAGE_ADVANCE", {"to_stage": target.value})
        return self.stage

    def _check_rust_verifier_parity(self, expected_root: str) -> bool:
        verifier = self.rust_verifier_bin
        if not verifier.is_file():
            return False

        proc = subprocess.run(
            [str(verifier), "--workspace", str(self.workspace)],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise Gate6TransitionError(
                f"Rust Gate 6 verifier failed (rc={proc.returncode}): {proc.stderr.strip()}"
            )

        try:
            rust_report = json.loads(proc.stdout)
        except json.JSONDecodeError as exc:
            raise Gate6TransitionError(f"Malformed Rust verifier output: {exc}") from exc

        if rust_report.get("status") != "PASS":
            raise Gate6TransitionError(f"Rust verifier status != PASS: {rust_report}")

        rust_root = rust_report.get("merkle_root_sha256")
        if rust_root != expected_root:
            raise Gate6TransitionError(
                f"Cross-runtime Merkle root divergence: py={expected_root}, rs={rust_root}"
            )
        return True

    def transition_s4_to_s5_gate6(self, require_rust_parity: bool = True) -> Gate6SealRecord:
        if self.stage != FsmStage.S4:
            self.halt_and_rollback(f"Gate 6 requires stage S4, found {self.stage.value}")
            raise Gate6TransitionError(f"Cannot execute Gate 6 from {self.stage.value}; must be S4")

        passed, report = verify_gate_6(self.workspace)
        if not passed:
            err = report.get("error", "Unknown Gate 6 failure")
            self.halt_and_rollback(err)
            raise Gate6TransitionError(f"Gate 6 verification failed: {err}")

        nodes = report.get("verified_nodes")
        edges = report.get("verified_dag_edges")
        schema_ver = report.get("schema_version")
        schema_sha = report.get("schema_sha256")
        merkle_root = report.get("merkle_root_sha256")

        if nodes != TOTAL_NODES or schema_ver != SCHEMA_VERSION or not merkle_root:
            reason = f"Invalid Gate 6 report invariants: {report}"
            self.halt_and_rollback(reason)
            raise Gate6TransitionError(reason)

        if self.pinned_merkle_root and merkle_root != self.pinned_merkle_root:
            reason = f"Pinned Merkle root mismatch: expected={self.pinned_merkle_root}, actual={merkle_root}"
            self.halt_and_rollback(reason)
            raise Gate6TransitionError(reason)

        try:
            rust_ok = self._check_rust_verifier_parity(merkle_root)
        except Gate6TransitionError as exc:
            self.halt_and_rollback(str(exc))
            raise

        if require_rust_parity and not rust_ok:
            reason = f"require_rust_parity=True but missing {self.rust_verifier_bin}"
            self.halt_and_rollback(reason)
            raise Gate6TransitionError(reason)

        seal = Gate6SealRecord(
            verified_nodes=nodes,
            verified_dag_edges=edges,
            schema_version=schema_ver,
            schema_sha256=schema_sha,
            merkle_root_sha256=merkle_root,
            rust_parity_verified=rust_ok,
        )
        self.seal_record = seal
        self.stage = FsmStage.S5
        self._record_event("GATE_6_SEALED_S5", {"merkle_root_sha256": seal.merkle_root_sha256})
        return seal


if __name__ == "__main__":
    fsm = AttestationFSM()
    for st in (FsmStage.S1, FsmStage.S2, FsmStage.S3, FsmStage.S4):
        fsm.advance_linear(st)

    try:
        seal = fsm.transition_s4_to_s5_gate6(require_rust_parity=True)
        print(
            json.dumps(
                {
                    "fsm_stage": fsm.stage.value,
                    "status": "SEALED",
                    "verified_nodes": seal.verified_nodes,
                    "verified_dag_edges": seal.verified_dag_edges,
                    "merkle_root_sha256": seal.merkle_root_sha256,
                    "rust_parity_verified": seal.rust_parity_verified,
                },
                indent=2,
            )
        )
    except Gate6TransitionError as exc:
        print(
            json.dumps(
                {"fsm_stage": fsm.stage.value, "status": "HALT_AND_ROLLBACK", "error": str(exc)},
                indent=2,
            ),
            file=sys.stderr,
        )
        sys.exit(1)