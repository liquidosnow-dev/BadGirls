# CURRENT_EVIDENCE_TO_UI_CONTRACT.md

**Status:** Shared state contract  
**Date:** 2026-12-07  
**Authority:** Binding design rule for all surfaces.

## EvidenceState

```ts
type EvidenceState =
  | "unknown"
  | "available"
  | "verified"
  | "stale"
  | "degraded"
  | "blocked"
  | "unavailable";
```

Every surfaced state must carry:

- `source` — origin of the observation
- `observedAt` — timestamp
- `freshness` / `expiresAt`
- `commit` or artifact reference (when applicable)
- `reason`
- `evidenceRef` — pointer to concrete evidence record

## Rules

1. The persona and any generative surface may **display** EvidenceState.  
2. Neither may **invent** or upgrade EvidenceState.  
3. A healthy / confident persona appearance is only permitted when backed by `verified` (or stronger) evidence.  
4. Stale, degraded, blocked, or unavailable evidence must be visually and narratively reflected.  
5. Failure of the underlying verifier or harness must not produce a false “healthy” persona state.

## Relationship to Existing Evidence

Current repository already contains:

- `evidence/runtime-evidence.json`
- `evidence/ACCEPTANCE_REPORT.md`
- WebGL Chromium runtime records

This contract extends those records into a uniform UI-binding language. It does not replace them.
