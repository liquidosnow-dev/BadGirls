#!/bin/sh
# step-gate.sh — zero-dependency POSIX mechanical turn gate.
# Usage:  step-gate.sh begin          (arm the gate for a new turn)
#         step-gate.sh step           (consume one of the 3 steps)
#         step-gate.sh status         (report remaining steps)
#         step-gate.sh end            (release the lock)
# Exit codes: 0 = allowed, 3 = BLOCKED (turn overflow), 4 = not armed.
set -u

LOCK="${BGC_STEP_LOCK:-/tmp/bgc_stepgate.lock}"
MAX_STEPS=3

cmd="${1:-}"
case "$cmd" in
  begin)
    if mkdir "$LOCK" 2>/dev/null; then
      printf '0' > "$LOCK/steps"
      echo "GATE ARMED: $MAX_STEPS steps available"
      exit 0
    fi
    echo "BLOCKED: gate already armed" >&2
    exit 3
    ;;
  step)
    [ -d "$LOCK" ] || { echo "BLOCKED: gate not armed" >&2; exit 4; }
    # POSIX lockfile discipline: atomic claim via mkdir of a claim dir
    if ! mkdir "$LOCK/claim" 2>/dev/null; then
      echo "BLOCKED: concurrent step claim" >&2
      exit 3
    fi
    steps=$(cat "$LOCK/steps")
    rm -rf "$LOCK/claim"
    if [ "$steps" -ge "$MAX_STEPS" ]; then
      echo "BLOCKED: turn overflow at $MAX_STEPS steps" >&2
      exit 3
    fi
    steps=$((steps + 1))
    printf '%s' "$steps" > "$LOCK/steps"
    echo "STEP $steps/$MAX_STEPS consumed"
    ;;
  status)
    [ -d "$LOCK" ] || { echo "gate not armed"; exit 4; }
    steps=$(cat "$LOCK/steps")
    echo "steps used: $steps / $MAX_STEPS"
    ;;
  end)
    rm -rf "$LOCK"
    echo "GATE RELEASED"
    ;;
  *)
    echo "usage: step-gate.sh {begin|step|status|end}" >&2
    exit 2
    ;;
esac
