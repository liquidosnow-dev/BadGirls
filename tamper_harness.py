#!/usr/bin/env python3
"""Fail-closed Protocol 600 tamper rejection harness.

Examples:
  python3 tamper_harness.py --repo /path/to/BadGirls
  python3 tamper_harness.py --repo . --source git

The git source archives HEAD into an isolated temporary directory, matching CI.
The default worktree source copies the checkout without .git/dependency/cache
material. Neither mode modifies the repository.
"""
from __future__ import annotations

import argparse
import errno
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

NODE_NAME = "P600-N342.json"
TAMPERED_TITLE = "TAMPERED_NODE_PAYLOAD"
IGNORED_DIRS = {".git", "node_modules", "dist", "build", "coverage", "__pycache__", ".pytest_cache"}


def run(command: list[str], cwd: Path, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    print(f"$ {' '.join(command)}")
    return subprocess.run(command, cwd=cwd, env=env, text=True, capture_output=True, check=False)


def print_result(label: str, proc: subprocess.CompletedProcess[str]) -> None:
    print(f"--- {label} exit={proc.returncode} ---")
    if proc.stdout:
        print(proc.stdout.rstrip())
    if proc.stderr:
        print(proc.stderr.rstrip(), file=sys.stderr)


def run_rust_verifier(workspace: Path) -> subprocess.CompletedProcess[str]:
    command = ["./bin/gate6_verifier", "--workspace", str(workspace)]
    try:
        return run(command, workspace)
    except OSError as exc:
        if exc.errno != errno.ENOEXEC:
            raise
        rustc = shutil.which("rustc")
        if not rustc:
            raise RuntimeError(
                "prebuilt Rust verifier is not executable on this runner and rustc is unavailable"
            ) from exc
        rebuilt = workspace / "bin" / "gate6_verifier-ci"
        print("Prebuilt verifier is incompatible with this runner; rebuilding rust/gate6_verifier.rs")
        build = run(
            [rustc, "--edition=2021", "rust/gate6_verifier.rs", "-O", "-o", str(rebuilt)],
            workspace,
        )
        if build.returncode:
            raise RuntimeError(
                f"portable Rust verifier rebuild failed (rc={build.returncode}): {build.stderr.strip()}"
            )
        return run([str(rebuilt), "--workspace", str(workspace)], workspace)


def materialize(repo: Path, source: str, destination: Path) -> None:
    if source == "git":
        print("$ git archive --format=tar HEAD")
        archive = subprocess.run(
            ["git", "archive", "--format=tar", "HEAD"], cwd=repo, capture_output=True, check=False
        )
        if archive.returncode:
            raise RuntimeError(archive.stderr.decode(errors="replace"))
        import io
        import tarfile
        with tarfile.open(fileobj=io.BytesIO(archive.stdout), mode="r:") as tar:
            tar.extractall(destination)
        return

    def ignore(directory: str, names: list[str]) -> set[str]:
        return {name for name in names if name in IGNORED_DIRS}

    shutil.copytree(repo, destination, ignore=ignore, dirs_exist_ok=True)


def tamper_node(workspace: Path) -> Path:
    node = workspace / "protocol_600" / "corpus" / NODE_NAME
    if not node.is_file():
        raise RuntimeError(f"missing tamper target: {node}")
    payload = json.loads(node.read_text(encoding="utf-8"))
    if "title" not in payload:
        raise RuntimeError(f"tamper target has no title field: {node}")
    payload["title"] = TAMPERED_TITLE
    node.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return node


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True, help="BadGirls repository checkout")
    parser.add_argument("--source", choices=("worktree", "git"), default="worktree")
    args = parser.parse_args()
    repo = args.repo.resolve()
    if not (repo / ".git").exists() and not (repo / ".git").is_file():
        print(f"ERROR: not a Git repository: {repo}", file=sys.stderr)
        return 2

    with tempfile.TemporaryDirectory(prefix="protocol600-tamper-") as temp:
        workspace = Path(temp) / "repo"
        workspace.mkdir()
        try:
            materialize(repo, args.source, workspace)
            target = tamper_node(workspace)
            print(f"source={args.source} repo={repo}")
            print(f"tampered={target.relative_to(workspace)} title={TAMPERED_TITLE}")

            py = run(
                [sys.executable, "python/attestation_fsm.py"],
                workspace,
                {**os.environ, "P600_WORKSPACE": str(workspace)},
            )
            print_result("Python FSM expected rejection", py)
            if py.returncode == 0:
                print("ERROR: Python verifier accepted the tampered corpus", file=sys.stderr)
                return 1

            rust = run_rust_verifier(workspace)
            print_result("Rust verifier expected rejection", rust)
            if rust.returncode == 0:
                print("ERROR: Rust verifier accepted the tampered corpus", file=sys.stderr)
                return 1

            print("Protocol 600 tamper harness: PASS (both runtimes rejected mutation)")
            return 0
        except (OSError, RuntimeError, json.JSONDecodeError) as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1


if __name__ == "__main__":
    raise SystemExit(main())
