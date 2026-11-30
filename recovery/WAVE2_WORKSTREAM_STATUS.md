# Protocol 600 / Bad Girls Wave 2 Workstream Status

**Baseline:** `4c2b42dffaf915479208077cc4db29e99831e676`  
**Working tree:** intentionally modified and uncommitted; Founder work preserved.  
**Release posture:** no release authorization requested or implied.

| Workstream | Status | Evidence and boundary |
|---|---|---|
| 1. Repository and provenance freeze | PASS | `wave2-working-tree-freeze.txt`, `RECOVERY_MANIFEST.json`, `SOURCE_INVENTORY.json`; current bytes hashed, historical identity not fully established |
| 2. Protocol 600 machine-readable recovery | BLOCKED | `protocol600-taxonomy.json` records attachment-backed claims; zero node-level records available, axiality remains UNKNOWN |
| 3. Mobile/native implementation gap | BLOCKED | Dart sources exist, but no `pubspec.yaml`, Flutter build graph, Drift schema, native build, or FFI model runtime manifest exists |
| 4. Security and attestation | PASS for current tested scope; BLOCKED for Protocol 600 final anchor | Current TypeScript/Dart JCS, Ed25519, and domain-separated Merkle code plus parity/chaos evidence exist; public-key registry and telemetry anchor are absent |
| 5. WebGL runtime resilience | PASS for initial runtime; NOT RUN for induced context resilience | Chromium shader/render/control evidence exists; context-loss/restoration reconstruction was not induced and mobile/cross-browser lanes were not run |
| 6. Release candidate and acceptance matrix | BLOCKED | Desktop web lane can be recommended as a local evidence-backed candidate; enterprise/mobile release requirements remain unresolved |
| 7. Integration and release candidate | NOT RUN | No release candidate was published, deployed, or authorized; dossier remains for Founder review |

## Current lane recommendation

The smallest defensible candidate is a **local desktop Chromium Liquid Glass Material Laboratory evidence build**, not an enterprise or mobile release. It is supported by the existing acceptance report and runtime record, with explicit limitations. Protocol 600, Flutter/mobile/native, 120fps, physical-device, and public-anchor requirements remain outside the accepted lane.

## Stop conditions

Stop release progression if any of the following remain unresolved: missing source records for the claimed 600 nodes; inability to reproduce the mobile/native dependency graph; absent public-key registry evidence for final verification; untested context restoration; or any request to convert a skipped or summary-only result into PASS.
