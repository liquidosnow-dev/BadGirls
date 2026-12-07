#!/bin/sh
# verify-v2.sh — zero-stub physical disk verification suite.
# Validates story graph integrity (recursive DFS), Dart structural invariants,
# and computes the raw-file domain-separated Merkle digest of the repo.
# Requires only python3 and POSIX sh. No mocks, no filler.
set -eu
cd "$(dirname "$0")/.."
exec python3 tools/verify_v2.py "$@"
