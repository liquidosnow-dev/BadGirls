# Release Acceptance Matrix and Roadmap

| Requirement | Source location | Implementation status | Test/result | Evidence | Provenance | Blocker | Authority |
|---|---|---|---|---|---|---|---|
| Actual WebGL2 canvas | `LiquidGlassLabView.tsx`, `LiquidGlassRenderer.ts` | Implemented | Chromium PASS | `evidence/runtime-evidence.json` | reconstructed/current checkout | cross-browser/device lanes absent | Founder review |
| Committed shader compile/link | `shaders.ts`, renderer/probe | Implemented | Chromium PASS | runtime record and capture | current checkout | compiler matrix absent | Founder review |
| Live optical controls | lab view and renderer uniforms | Implemented | IOR/pointer interaction PASS | browser console record | reconstructed/current checkout | per-parameter pixel/uniform trace not retained | Founder review |
| Fail-closed unknown evidence | `runtimeEvidence.ts`, regression test | Implemented | Unit PASS | `runtimeEvidence.test.ts` | reconstructed | broader failure injection absent | Founder review |
| Context restoration | lab listeners only | Partial | NOT RUN | resilience report | reconstructed | no induced event/resource reconstruction | Founder review |
| JCS/Ed25519/Merkle primitives | TypeScript/Dart attestation sources | Implemented for tested scope | parity/hardening/chaos PASS | existing test outputs | current checkout | final public registry anchor absent | Founder review |
| 600-node taxonomy | attachment only | Missing source | BLOCKED | `protocol600-taxonomy.json` with zero observed records | external copied claim | node corpus absent | Founder review |
| Flutter/Drift/native lane | Dart sources only | Incomplete | BLOCKED/NOT RUN | mobile gap report | current checkout + summary | manifests, dependencies, native build, device evidence absent | Founder review |
| Supplied Dart/Flutter code artifact | `attachments/liquid_os_dart_flutter_codebase.txt` | External copied structure only | NOT RUN; simulated paths identified | `DART_FLUTTER_ARTIFACT_AUDIT.md` | external copied | no separate files, lockfile, native build, tests; hardcoded/fallback execution paths | Founder review |
| Enterprise release candidate | directives only | Not prepared | NOT RUN | workstream status | reconstructed planning artifact | unresolved critical gaps | Founder review |

## Release lanes

### Lane A — local desktop web evidence candidate

**Status:** defensible for local review only. It is supported by fresh Chromium runtime evidence and passing repository checks. It is not a production designation and has not been published.

### Lane B — Flutter/mobile/native candidate

**Status:** blocked. Recover the authoritative Flutter project, dependency manifests, Drift schema, native runtime build, model artifacts, and physical-device test evidence before implementation claims are made.

### Lane C — Protocol 600 enterprise candidate

**Status:** blocked. Recover the node-level taxonomy, benchmark inputs, physical audit scripts/files, registry anchor, and complete history before accepting the attachment’s release banner.

## Prioritized roadmap

1. **P0 — Recover authoritative sources.** Obtain the missing Protocol 600 node corpus, historical export, Flutter/native project, physical audit inputs, and registry artifacts. Stop if source identity cannot be established.
2. **P0 — Add WebGL resilience harness.** Induce controlled context loss where supported, verify reconstruction and texture re-upload, and keep failures separate from unsupported environments.
3. **P1 — Establish mobile build reproducibility.** Add or recover manifests only after architecture review; run analyzer, unit, native build, and device lanes.
4. **P1 — Complete security boundary audit.** Establish key custody, public registry verification, append-only ledger durability, and independent anchor evidence.
5. **P2 — Build the release candidate dossier.** Re-run all lanes, produce a signed/hashed artifact manifest where authorized, document rollback, and request Founder approval before publication.

## Stop conditions

Do not advance to enterprise or production readiness while any critical source, mobile build, public-anchor, or resilience evidence remains missing. Do not convert `BLOCKED`, `NOT RUN`, or `UNKNOWN` into PASS.
