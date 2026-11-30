# Wave 3 Red-Team Acceptance Audit — Workstream 08

- **Repository:** `/tmp/BadGirls-independent`
- **Requested pushed/baseline commit:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`
- **Observed `HEAD`:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f` (verified-local, `git rev-parse HEAD`, exit 0)
- **Audit mode:** read-only. No implementation, credentials, deployment, commit, push, or attachment overwrite was performed.
- **Report status:** **FAIL** for release/acceptance approval. Local code checks are green, but provenance is stale and several advertised success/fallback paths are simulated or unsupported.

## Executive conclusion

The pushed commit is present locally and the declared TypeScript/Python command suite passes when rerun independently. This supports a narrow **verified-local** result for static analysis, Vite build, TypeScript tests, Python parity/hardening, and the eight-case chaos runner. It does **not** support a production, mobile, native, browser-resilience, or enterprise release approval.

The primary acceptance failure is provenance: `evidence/runtime-evidence.json`, `evidence/ACCEPTANCE_REPORT.md`, `evidence/provenance.txt`, `src/design-system/liquid-glass/runtimeEvidence.ts`, and the recovery manifest identify the older parent commit `4c2b42dffaf915479208077cc4db29e99831e676`, while the requested/current commit is `10d08ce92c4245a2f5a4971f3100f8d68086e42f`. The retained Chromium/WebGL record is therefore **claim-only/historical for this baseline**, even though its own checksum is valid.

A second material failure is semantic overclaiming in local fallback paths. `src/App.tsx` uses a leaf digest and sentinel key values when signing is unavailable, but still stores `stage: 'L5_VERIFIED'`. `src/domain/localLlmService.ts` explicitly describes a stub, fabricates a native pointer when no FFI binding exists, and emits deterministic prompt-derived words. The passing tests prove the fallback contract, not actual GGUF/native inference. The chaos runner's `flutter_dart_parity_artifacts` row only verifies that six files exist; it is not Dart/Flutter execution.

## Area disposition

| Area | Status | Evidence classification | Determination |
|---|---|---|---|
| Requested commit identity | **PASS** | verified-local | `git rev-parse HEAD` exactly matched `10d08ce…`; commit parent is `4c2b42d…`. |
| Working-tree integrity | **UNKNOWN** | verified-local observation, scope-limited | Branch is `main...origin/main`; untracked `__pycache__/`, `tests/__pycache__/`, and `recovery/wave3/` existed. No cleanup was performed. |
| TypeScript lint | **PASS** | verified-local | `npm run lint` exit 0 (`tsc --noEmit`). |
| Production build | **PASS** | verified-local | `npm run build` exit 0; 1,713 modules transformed. Vite emitted a non-fatal `__dirname`/native config warning. |
| TypeScript unit tests | **PASS** | verified-local | `npm run test` exit 0; 33 passed, 0 failed, 0 skipped. |
| Python parity/hardening | **PASS** | verified-local | `npm run test:parity` exit 0; both suites reported passed. |
| Chaos runner overall | **FAIL** | verified-local execution, semantically mixed | Process exits 0 and reports 8/8, but the Flutter row is a presence check, not a Flutter/Dart test; therefore it cannot substantiate cross-runtime/mobile acceptance. |
| Aggregate local CI script | **PASS** | verified-local, narrow | `npm run ci` exit 0. Same limitation: no browser, Flutter, native, device, or context-loss lane. |
| Release checksum file | **PASS** | verified-local, limited | `sha256sum -c release/SHA256SUMS` exit 0 for 10 listed evidence/recovery files. This authenticates listed bytes only, not source-to-runtime provenance. |
| Retained Chromium/WebGL runtime evidence | **FAIL** for current baseline | claim-only/historical | Record says source commit `4c2b42d…`, not current `10d08ce…`; no fresh browser run was performed. |
| WebGL context loss/restoration | **NOT RUN** | configured-not-run/unknown | `LiquidGlassLabView.tsx` listens for events but only marks restored state unknown and requests reload; renderer has no resource reconstruction or scene re-upload. |
| WebGL fallback/resilience claim | **FAIL** for acceptance | source-present, runtime-unverified | CSS fallback exists, but context-loss fallback was not induced or browser-verified. |
| Local LLM/native FFI | **FAIL** for implementation claim | simulated unless bindings injected | No model/native library is present. Default path uses pointer `0x00007f9a40200000` and deterministic `simulatedResponseWords`. |
| Flutter/Dart build/parity | **BLOCKED** | configured-not-run/blocked | No root `pubspec.yaml`; `flutter`, `dart`, and `glslangValidator` were not found. CI conditionally skips Flutter when the manifest is absent. |
| Native/mobile/device release | **BLOCKED** | absent/blocked | No native build graph, model bytes, device run, or physical GPU evidence. |
| Protocol 600 / enterprise release | **FAIL** | claim-only/planning-only | Existing matrix/dossier correctly leaves taxonomy, mobile/native, public anchor, resilience, and enterprise readiness blocked or not run. |
| Release approval | **FAIL** | evidence-backed rejection | Stale runtime identity, simulated fallbacks, missing browser/mobile/native evidence, and unsupported enterprise claims prevent approval. |

## Verified-local positive evidence

1. `git rev-parse HEAD` returned the exact requested commit: `10d08ce92c4245a2f5a4971f3100f8d68086e42f`.
2. `npm run lint` returned exit **0**.
3. `npm run build` returned exit **0**. Output included `dist/index.html`, CSS, and JS bundles; Vite warned about `__dirname` in `vite.config.ts` but did not fail.
4. `npm run test` returned exit **0** with **33 passed, 0 failed, 0 skipped**.
5. `npm run test:parity` returned exit **0** with `ALL PARITY & CRYPTO CHECKS PASSED` and `PYTHON HARDENING & WAL CHAOS TESTS PASSED`.
6. `npm run test:chaos` returned exit **0** and printed eight PASS rows. The row named `flutter_dart_parity_artifacts` says only “All 6 Dart parity & hardening files verified present”; this is a file-presence check, not Dart execution.
7. `npm run ci` returned exit **0**, but its script is exactly lint/build/unit/parity/chaos and contains no browser, device, Flutter, native, or context-loss test.
8. `sha256sum -c release/SHA256SUMS` returned exit **0**. Relevant current hashes include:
   - `evidence/runtime-evidence.json`: `7a8d0fa037a3572094517d73fec24dd475f9674a41d69e7a30ce9e521f408079`
   - `evidence/ACCEPTANCE_REPORT.md`: `af1be191c0af3aa3573153fe27e51155965385e204cfcd2e9a6b4e6051fc1bfc`
   - `evidence/provenance.txt`: `fd7974e70b9cfd9674ec15568ccb3f184673b39346eac80f67975c52c2603085`
   - `src/design-system/liquid-glass/runtimeEvidence.ts`: `42ee204cc0a5a211fe854e64dd8a0ec67b481d2536ee2a0e4dd6f7b7849e24a6`
   - `src/domain/localLlmService.ts`: `808b04a8f1211e2913b7171cbd099c8b9e03aea97e0306a1c0fed6f110e942ad`
   - `src/App.tsx`: `9070bbb00bb97f57f9e62d0fc556f0f571dcc03e8bd30f994c1886d6e43a1a23`

These passes establish that the checked-in local web code and its declared test commands are runnable in this environment. They do not validate claims outside those commands.

## Provenance and hash mismatch findings

### Defect R-01 — stale runtime source identity (high, verified-local)

`git show -s --format='%H%n%P%n%ci%n%s' HEAD` returned:

```text
10d08ce92c4245a2f5a4971f3100f8d68086e42f
4c2b42dffaf915479208077cc4db29e99831e676
2026-11-30 21:01:16 +0000
feat(liquid-glass): ship evidence-backed material laboratory
```

However, the following committed files still bind evidence or runtime defaults to `4c2b42d…`:

- `src/design-system/liquid-glass/runtimeEvidence.ts:39` — `UNKNOWN_EVIDENCE.sourceCommit` is hardcoded to the parent commit.
- `evidence/runtime-evidence.json:7` — `sourceCommit` is `4c2b42d…`.
- `evidence/ACCEPTANCE_REPORT.md:6,67` — browser baseline/source commit is `4c2b42d…`.
- `evidence/provenance.txt:2` — `commit=4c2b42d…`.
- `recovery/RECOVERY_MANIFEST.json:5` and `recovery/WAVE2_WORKSTREAM_STATUS.md:3` — older baseline metadata.

The release checksum succeeds because the checksum file records the current bytes of these stale documents; it does not prove that the browser capture ran against HEAD. The shader digest may match `shaders.ts`, but it does not bind the complete application revision or runtime bundle to HEAD. This is a **hash/provenance integrity defect**, not a checksum failure.

### Defect R-02 — release manifest scope is incomplete (medium/high)

`release/SHA256SUMS` covers 10 evidence/recovery artifacts, but does not cover `src/**`, `server.ts`, `package.json`, `bun.lock`, `public/manifest.json`, or the built runtime bundle. It cannot independently establish source-to-evidence identity. The manifest is therefore useful byte integrity evidence but not a release attestation.

## Simulated success and fallback findings

### Defect R-03 — offline digest is labeled verified attestation (high, verified-local)

In `src/App.tsx`:

- Lines 85–87 initialize `signatureHex = leafHash`, `publicKeyHex = 'local_offline_session'`, and `signedMessage = leafHash`.
- Lines 105–107 catch signing/network failures and retain those placeholders.
- Lines 109–122 then create the audit entry with `stage: 'L5_VERIFIED'` regardless of whether signing succeeded.
- Seed entries at lines 154–156 use `signatureHex = leafHash`, `publicKeyHex = 'session_key'`, and `signedMessage = leafHash`; lines 174–187 similarly assign `L5_VERIFIED` after an unavailable signing request.

A SHA-256 leaf digest is not an Ed25519 signature. The detailed proof UI may display an offline-digest result, but the ledger stage and fields overstate authoritative verification. This is a **simulated/unsupported success claim** and a release-blocking defect.

### Defect R-04 — local LLM path is explicitly a deterministic stub (high, verified-local)

`src/domain/localLlmService.ts` identifies itself at lines 91–95 as a “Stub implementation simulating” an FFI worker. At lines 225–227, absence of injected bindings yields the hardcoded pointer `0x00007f9a40200000`; no native library or model bytes are loaded. At lines 304–335, inference emits prompt-derived `simulatedResponseWords` such as `[FFI:<model>:nCtx=…] Analyzed … via non-blocking ring-buffer worker.`

The tests that pass around this service verify bounds/state/contract behavior and injected mock bindings; they do not prove GGUF load, native symbol resolution, NNAPI/CPU inference, or device execution. Any UI claim of actual offline local-model inference from the default path is unsupported.

### Defect R-05 — chaos “Flutter parity” is simulated presence validation (medium/high)

`npm run test:chaos` reports `flutter_dart_parity_artifacts` PASS based on “All 6 Dart parity & hardening files verified present.” No Dart compiler or Flutter test runner is invoked. The repository has no root `pubspec.yaml`, and CI at `.github/workflows/ci.yml:42–56` only runs the Flutter job when `hashFiles('pubspec.yaml') != ''`; `.github/workflows/ci.yml:68–72` explicitly reports Flutter validation NOT RUN otherwise. This must not be promoted to a Flutter parity pass.

### Defect R-06 — recovery documents correctly disclose some simulations, but cannot repair implementation claims

`recovery/DART_FLUTTER_ARTIFACT_AUDIT.md`, `recovery/WEBGL_RESILIENCE_REPORT.md`, and `recovery/RELEASE_ACCEPTANCE_MATRIX.md` explicitly identify simulated fallback paths, missing manifests, and unrun resilience. These are useful claim/context records, not execution proof. Their honest limitations do not make the underlying simulated code production-safe.

## WebGL/runtime evidence findings

### Defect R-07 — retained browser evidence is not attributable to current HEAD (high)

`evidence/runtime-evidence.json` reports WebGL2 available, shader/link passed, canvas `536 × 334`, IOR `1.18 → 1.9`, pointer dispatch, and 33 tests/8 chaos scenarios. It also says `sourceCommit: 4c2b42d…` and `workingTree: local uncommitted implementation`. `evidence/browser-console-interaction.txt` has no independent commit binding. Consequently, the browser result is **claim-only/historical** for the requested `10d08ce…`, not a fresh PASS for this audit.

### Defect R-08 — context recovery is not implemented or tested (high)

`src/components/LiquidGlassLabView.tsx:87–95` listens for context loss/restoration, marks loss `failed`, and marks restoration `unknown` with “rerun required.” The rerun path at line 118 is `window.location.reload()`. `src/design-system/liquid-glass/LiquidGlassRenderer.ts:56–61,74–109` holds immutable context/program/VAO/buffer/texture handles created only in the constructor; `setScene` at lines 112–121 uploads the texture once and does not retain a restoration source. There is no resource reconstruction, uniform rebinding, scene re-upload, or state-preserving restore path.

`evidence/runtime-evidence.json:25` reports `contextEvents: []`, meaning no event occurred in the retained run. No browser harness or induced event was run here. Therefore context-loss/restoration is **NOT RUN**, and the source indicates recovery would require a full page rerun rather than renderer recovery.

### Defect R-09 — browser/device/accessibility/performance lanes are absent or unrun

No `glslangValidator` or Playwright binary/package was found; no browser rerun was performed. CI has no WebGL browser job, context-loss test, accessibility/device lane, or sustained GPU timing test. The retained `50.4 ms` frame interval is browser RAF telemetry, not a GPU-time or 120fps qualification.

## Flutter/native and release claims

- `pubspec.yaml` is absent.
- `flutter` and `dart` were not found (`command -v` produced no path; prior audit records classify them unavailable).
- The current Dart files under `lib/` are path-backed source, not a buildable Flutter package.
- No native Android/iOS build graph, C/C++/Rust library, model manifest/weights, FFI symbol implementation, physical device run, or native artifact hash is present.
- The conditional CI configuration is an explicit configured-not-run status, not a successful mobile lane.
- Protocol 600’s claimed 600-node corpus and physical audit inputs remain absent; `recovery/protocol600-taxonomy.json` contains no observed node corpus sufficient to validate the banner.

These areas are **BLOCKED**, not PASS. Enterprise release acceptance is **FAIL** until source identity, native/mobile inputs, browser resilience, and authoritative attestation boundaries are repaired and rerun.

## Unsupported release statements

The following statements must not be treated as release authorization or broad acceptance:

1. “Ship evidence-backed material laboratory” in the commit subject does not establish release readiness.
2. The retained acceptance report's “operationally verified” wording is limited to its earlier sandbox run and explicitly says it is not production; its source commit is stale for this audit.
3. A checksum pass over evidence files does not prove the source revision that generated them.
4. The chaos runner's eight PASS rows do not include real Flutter execution, native inference, browser rendering, or context restoration.
5. A local digest/sentinel-key entry with `L5_VERIFIED` is not an Ed25519-attested ledger record.
6. Deterministic prompt-token output and fabricated native pointers are not local GGUF/NNAPI inference.
7. A CSS fallback and event listener are not proof of context-loss recovery or device compatibility.
8. Existing recovery/dossier recommendations are planning evidence; they do not constitute an authorized release candidate or deployment.

## Required blockers before any acceptance PASS

1. Remove hardcoded/stale source identity and make runtime evidence bind to the actual audited revision; regenerate browser evidence against `10d08ce…`.
2. Expand release attestation/hashes to include source/runtime inputs needed to reproduce the evidence, not only reports and images.
3. Separate offline digest records from Ed25519-attested records; never assign `L5_VERIFIED` or call a digest an Ed25519 signature when signing fails.
4. Make local inference fail closed without a verified native/model binding, or label the deterministic test double unambiguously and exclude it from production claims.
5. Recover a real Flutter package with `pubspec.yaml`/lockfile and native build graph; run analyzer, parity tests, native builds, and device lanes.
6. Add a browser harness that induces context loss/restoration and verifies program/VAO/buffer/texture reconstruction, scene re-upload, option/pointer preservation, and fallback usability.
7. Add CI coverage for browser runtime, context loss, accessibility preferences, visibility pause/resume, and release provenance checks.
8. Preserve Protocol 600 and enterprise/mobile lanes as BLOCKED/NOT RUN until authoritative source corpora and execution artifacts exist.

## Commands executed

All commands were run from `/tmp/BadGirls-independent`; no source modifications were made.

| Command | Exit/result |
|---|---:|
| `git status --short --branch` | 0; `main...origin/main` plus untracked `__pycache__/`, `tests/__pycache__/`, `recovery/wave3/`. |
| `git rev-parse HEAD` | 0; `10d08ce92c4245a2f5a4971f3100f8d68086e42f`. |
| `git show -s --format='%H%n%P%n%ci%n%s' HEAD` | 0; parent `4c2b42d…`, subject `feat(liquid-glass): ship evidence-backed material laboratory`. |
| `npm run lint` | 0; TypeScript no-emit check passed. |
| `npm run build` | 0; Vite build passed with non-fatal `__dirname` warning. |
| `npm run test` | 0; 33 passed, 0 failed, 0 skipped. |
| `npm run test:parity` | 0; parity and Python hardening passed. |
| `npm run test:chaos` | 0; runner says 8/8, including presence-only Dart row. |
| `npm run ci` | 0; aggregate local web/Python script passed. |
| `sha256sum -c release/SHA256SUMS` | 0; all 10 listed files OK. |
| `sha256sum` on evidence/source files | 0; hashes recorded above. |
| `grep -RInE '4c2b42d…|10d08ce…' evidence recovery src release walkthrough.md` | 0; found stale parent references in runtime/evidence/recovery files and current HEAD references in Wave 3 reports. |
| `command -v npm; npm --version` | 0; npm 10.9.9. |
| `command -v bun` | 0; Bun present. |
| `command -v flutter` | 1/no path; unavailable. |
| `command -v dart` | 1/no path; unavailable. |
| `command -v glslangValidator` | 1/no path; unavailable. |
| `[ -f pubspec.yaml ]` | false; root Flutter manifest absent. |
| `find`, `git ls-files`, `grep`, `sed`, `nl`, `cat` source/evidence inspections | 0/successful inspection. |

## Final verdict

**FAIL.** The repository's local web checks are reproducibly green for their limited scope, and the evidence package is checksum-consistent as a set of files. It is not an independently authoritative release package for the requested commit. Runtime provenance is stale, the default local LLM and offline attestation behaviors contain simulated success paths, Flutter/native/browser resilience acceptance is blocked or not run, and no unsupported release statement should be promoted to PASS.
