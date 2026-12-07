# Wave 3 Audit — 07-enterprise-integration

**Repository:** `/tmp/BadGirls-independent`  
**Workstream:** `07-enterprise-integration`  
**Required baseline/pushed commit:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`  
**Observed `HEAD`:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f` (verified locally)  
**Audit mode:** read-only source/evidence inspection; no source modification, commit, push, deploy, credential change, or attachment overwrite performed.

## Executive verdict

**Status: FAIL.** The repository has useful local evidence and good fail-closed tests, but enterprise integration evidence is not authoritative end-to-end. The most material defect is provenance divergence: the runtime evidence model, recorded runtime evidence, acceptance report, and recovery manifest identify source commit `4c2b42dffaf915479208077cc4db29e99831e676`, while the mandated baseline and current `HEAD` are `10d08ce92c4245a2f5a4971f3100f8d68086e42f`. Therefore the UI can present a runtime result tied to a different source revision than the audited checkout.

A second material defect is an offline attestation success path. In `/tmp/BadGirls-independent/src/App.tsx`, failed/unavailable connected signing falls back to `signatureHex = leafHash`, a sentinel public key (`local_offline_session` or `session_key`), and `stage: 'L5_VERIFIED'`. The UI does distinguish an invalid key as `OFFLINE DIGEST` during manual proof verification, but the ledger row and stage still represent the entry as verified/Ed25519-attested. This allows presentation/state metadata to overstate authoritative evidence even though the cryptographic proof button itself generally fails closed.

## Evidence classification

| Area | Classification | Determination |
|---|---|---|
| Current checkout commit | **verified-local** | `git rev-parse HEAD` returned the required baseline exactly. |
| TypeScript static analysis | **verified-local** | `bun run lint` / `tsc --noEmit` exit `0`. |
| Unit tests | **verified-local** | `bun run test` exit `0`; 33 passed, 0 failed. |
| Python parity/hardening | **verified-local** | `bun run test:parity` exit `0`; both suites reported passed. |
| Release checksum file | **verified-local, but limited** | `sha256sum -c release/SHA256SUMS` exit `0`; it authenticates listed evidence/package files only, not the source-to-runtime commit binding. |
| Runtime Chromium record | **claim-only / historical external-to-this-baseline** | `evidence/runtime-evidence.json` is internally valid JSON and hash-listed, but records source commit `4c2b42d…`, not the required/current `10d08ce…`; no fresh browser run was performed in this audit. |
| Browser interaction capture | **claim-only / historical** | `evidence/browser-console-interaction.txt` records successful browser interactions, but has no commit binding and is tied by neighboring records to `4c2b42d…`. |
| WebGL runtime probe implementation | **verified-local source; configured-not-run here** | `runtimeEvidence.ts` and `LiquidGlassLabView.tsx` are present and statically inspected; the browser probe was not rerun during this audit. |
| Evidence visual projection | **verified-local implementation, insufficient authority boundary** | Tests pass, but the projection accepts caller-supplied `state`, `label`, and provenance fields; it does not itself verify a signature, digest, freshness, or source revision. |
| Offline local LLM | **simulated** when no FFI bindings are injected | `src/domain/localLlmService.ts:304-345` emits deterministic `simulatedResponseWords`; default model handle uses hardcoded pointer `0x00007f9a40200000` when no native binding exists. |
| Dart/Flutter FFI lane | **blocked / configured-not-run** | FFI loader falls back to stub mode; no `pubspec.yaml`, native library, or Flutter toolchain is present. CI explicitly emits NOT RUN when the manifest is absent. |
| Connected Gemini path | **configured-not-run** | Client/server paths and explicit fallback metadata exist, but no connected service execution or credential-backed test was performed in this audit. |
| Enterprise/Protocol 600 readiness | **blocked** | Existing recovery matrix/dossier explicitly marks taxonomy, mobile/native, public anchor, resilience, and enterprise release lanes blocked or not run. |
| Working tree cleanliness | **unknown/dirty outside source baseline** | Existing untracked `__pycache__/`, `tests/__pycache__/`, and `recovery/wave3/` were present. No cleanup was performed. |

## 1. Baseline, repository state, and provenance

### Verified local

- `git rev-parse HEAD` returned `10d08ce92c4245a2f5a4971f3100f8d68086e42f`, matching the required baseline.
- `git status --short --branch` reported `## main...origin/main` plus untracked `__pycache__/`, `tests/__pycache__/`, and `recovery/wave3/`. These were preserved.
- `release/SHA256SUMS` itself verifies successfully against all listed paths (exit `0`). The SHA-256 for `evidence/runtime-evidence.json` is `7a8d0fa037a3572094517d73fec24dd475f9674a41d69e7a30ce9e521f408079`, matching both the working file and `git show HEAD:evidence/runtime-evidence.json`.

### Defect E-01 — stale/mismatched runtime provenance (high)

The following committed artifacts hardcode or record the old commit `4c2b42dffaf915479208077cc4db29e99831e676`:

- `src/design-system/liquid-glass/runtimeEvidence.ts:39` — `UNKNOWN_EVIDENCE.sourceCommit` is hardcoded to `4c2b42d…`.
- `evidence/runtime-evidence.json:7` — `sourceCommit` is `4c2b42d…`.
- `evidence/ACCEPTANCE_REPORT.md:6,67` — runtime source commit is `4c2b42d…`.
- `evidence/provenance.txt:2` — `commit=4c2b42d…`.
- `recovery/RECOVERY_MANIFEST.json:5` and multiple recovery documents — baseline is `4c2b42d…`.

Because the UI displays `evidence.sourceCommit.slice(0, 12)` at `src/components/LiquidGlassLabView.tsx:153`, a user can see a plausible commit identifier that does not identify the audited/current checkout. The source digest in the acceptance record (`7d6fe3cf4ff9066e0602e0029384a38b2fbef73b36f7ad36d9513e817e2c52f2`) matches the current `src/design-system/liquid-glass/shaders.ts` hash, but that only binds shader bytes, not the complete application revision or runtime artifact. This is therefore **verified-local hash evidence with a broken source-revision binding**, not enterprise-grade provenance.

## 2. Evidence model and UI projection

### Positive controls verified locally

- `src/design-system/liquid-glass/evidenceVisualModel.ts:21-28` downgrades a claimed `verified` state to `unverified` unless `sourceRef`, `observedAt`, and `verificationMethod` are present.
- `src/design-system/liquid-glass/evidenceVisualModel.ts:47-53` only permits the verified mark when the derived state is `verified` and includes an accessible description with reference/time/method.
- `src/domain/liquidGlassEvidence.test.ts:5-52` covers valid provenance, missing provenance downgrade, non-verified states, and failure reasons.
- `src/design-system/liquid-glass/runtimeEvidence.ts:24-40,97-99` initializes browser evidence to `unknown` with null measurements, empty diagnostics, and no shader digest.
- `src/design-system/liquid-glass/runtimeEvidence.ts:63-94` sets `verified` only after a live WebGL2 context, shader compilation, and program link succeed; failed context/compile/link paths carry failure state.
- `src/components/LiquidGlassLabView.tsx:61-80` only starts the renderer after `probe.state === 'verified'`; frame updates change the displayed state to `active`.
- `src/components/LiquidGlassLabView.tsx:87-95` changes state to `failed` on context loss and `unknown` after restoration, requiring a rerun.

### Defect E-02 — projection is presentation-safe only by convention (medium/high)

`projectEvidenceState` is explicitly documented as “Presentation-only” (`evidenceVisualModel.ts:14`) and trusts its caller for `state`, `sourceRef`, timestamp, and verification method. It does not cryptographically verify the evidence digest, validate freshness against `freshUntil`, compare the source revision to the current checkout, or consult an authoritative verifier. A caller can provide `state: 'verified'`, a fabricated non-empty reference, timestamp, and method and receive `canShowVerifiedMark: true`. This is a **verified-local implementation limitation**: the projection does not independently let presentation override the verifier, but the repository has no type/enforced authority boundary preventing an untrusted caller from doing so.

The same function preserves `model.label` (`evidenceVisualModel.ts:46`) even when the derived state is downgraded. Thus a model with state `verified` but missing provenance can render a custom positive label such as `Looks good` while the class/accessible description says unverified. Existing tests validate the class and accessibility description, but do not assert that the visible label cannot be misleading.

## 3. Hardcoded success and offline/connected profiles

### Defect E-03 — offline digest is inserted into an L5 verified ledger entry (high)

`src/App.tsx:85-87` initializes connected attestation fields as:

- `signatureHex = leafHash`
- `publicKeyHex = 'local_offline_session'`
- `signedMessage = leafHash`

If `/api/attestation/sign` fails or is unavailable, the catch at `src/App.tsx:105-107` retains these placeholders. The seed path repeats the behavior at `src/App.tsx:154-156,174-175`, using `publicKeyHex = 'session_key'`.

Both normal and seed entries are then assigned `stage: 'L5_VERIFIED'` (`src/App.tsx:120` and `187`) regardless of whether server signing succeeded. The fallback is a deterministic local digest, not an Ed25519 signature. This is **simulated/claim-only success metadata**, not authoritative cryptographic evidence.

The proof verifier partly contains the problem: `src/components/AttestationView.tsx:92-112` recognizes only 64/88-hex public keys as SPKI/raw keys and otherwise returns `ed25519Valid=false`; the result label at `:293-297` says `OFFLINE DIGEST` for the sentinel. However, the table still labels the field “Ed25519 Signature” (`:309-310`) and the entry’s stage remains L5 verified. This creates a split authority where the detailed verification action is honest but the surrounding ledger/state presentation overstates success.

### Defect E-04 — default local inference is deterministic simulation (medium)

`src/domain/localLlmService.ts:91-95` calls the implementation a stub. Without injected FFI bindings, `:225-227` uses a hardcoded native pointer string and `:304-345` emits prompt-derived `simulatedResponseWords`; no model weights or native runtime are loaded. The tests at `src/domain/localLlmService.test.ts:5-42` intentionally exercise this fallback and pass, so those passes verify contract behavior, not real local model inference. Injected bindings are tested at `:44-80`, but that is a mock binding, not a native library execution.

The preserved Dart implementation has the same boundary: `lib/data/local_llm_service_impl.dart:37-55` probes libraries and returns null bindings on failure; `:108-110` describes a worker stub; `:152-165` tokenizes and echoes prompt words. This lane is therefore **simulated** unless a native artifact is supplied and executed.

### Connected profile

`src/domain/geminiBridgeClient.ts:322-354` has an explicit fallback contract: authentication failures (401/403) propagate, while other failures call a fallback function and set `fallbackUsed: true`, `model: 'local_fallback'`, and `backend: 'local_archive'`. This is a positive observability control in source, but connected execution was **configured-not-run** in this audit. `server.ts:299-315` exposes `/api/health` with `ok`, key-presence, active brain, and attestation public-key metadata; no service run was performed here.

## 4. Manifests, hashes, and build/CI coverage

### Verified local

- `public/manifest.json` and the untracked/generated `dist/manifest.json` are byte-identical (`cmp` exit `0`). Only `public/manifest.json` is tracked according to `git ls-files`; the generated `dist` copy is not a source-of-truth manifest.
- JSON parsing succeeded for `evidence/runtime-evidence.json`, `public/manifest.json`, `dist/manifest.json`, `recovery/RECOVERY_MANIFEST.json`, and `recovery/SOURCE_INVENTORY.json` (exit `0`).
- `.github/workflows/ci.yml:27-40` configures locked dependency installation, lint, build, unit, parity, and chaos jobs.
- `.github/workflows/ci.yml:42-56` runs Flutter only if `pubspec.yaml` exists. `.github/workflows/ci.yml:58-73` explicitly reports Flutter validation NOT RUN when it does not.

### Configured-not-run / blocked

- `package.json` defines `build`, `lint`, `test`, `test:parity`, `test:chaos`, and aggregate `ci`; the aggregate CI job was not run in this audit.
- No root `pubspec.yaml` exists; `flutter` and `dart` were not found in the environment. Flutter/mobile/native evidence is blocked, consistent with `recovery/RELEASE_ACCEPTANCE_MATRIX.md`.
- The checksum manifest covers release/evidence/recovery outputs, but not `src/**`, `server.ts`, `package.json`, manifests, or the full runtime bundle. It cannot prove that the recorded evidence came from the current baseline.

## 5. Existing acceptance claims and enterprise gaps

`evidence/ACCEPTANCE_REPORT.md` and `evidence/runtime-evidence.json` claim desktop Chromium WebGL success, 33 unit tests, parity, hardening, and 8/8 chaos scenarios. These are **claim-only for this audit run**: the records are retained and checksum-verified, but no command output or fresh browser session was rerun here, and the recorded source commit is stale. The report itself honestly limits the claim to desktop Chromium and says context loss/restoration was not induced.

`recovery/RELEASE_ACCEPTANCE_MATRIX.md` correctly classifies context restoration as NOT RUN, Flutter/mobile/native as BLOCKED, Protocol 600 taxonomy as BLOCKED, and enterprise release as NOT RUN. `recovery/UNIFIED_RELEASE_DOSSIER.md` recommends only the local desktop Chromium lane. These documents are useful **claim/context evidence**, not an enterprise release authorization.

## 6. Commands executed and results

All commands were run from `/tmp/BadGirls-independent` without source edits:

| Command | Exit/result |
|---|---:|
| `git status --short --branch` | `0`; baseline branch plus pre-existing untracked caches/recovery output. |
| `git rev-parse HEAD` | `0`; `10d08ce92c4245a2f5a4971f3100f8d68086e42f`. |
| `git ls-files` / `git grep ...` / `grep` / `nl -ba` / `sed` / `cat` | `0` or successful inspection; used to inspect tracked files and relevant paths. |
| `sha256sum -c release/SHA256SUMS` | `0`; all 10 listed records OK. |
| `sha256sum src/design-system/liquid-glass/shaders.ts` | `0`; `7d6fe3cf4ff9066e0602e0029384a38b2fbef73b36f7ad36d9513e817e2c52f2`. |
| `cmp -s public/manifest.json dist/manifest.json` | `0`; manifests byte-identical. |
| `python3` JSON parse for five JSON files | `0`; all parsed successfully. |
| `bun run lint` | `0`; `tsc --noEmit`. |
| `bun run test` | `0`; 33 passed, 0 failed. |
| `bun run test:parity` | `0`; parity and Python hardening reported passed. |
| `test -d node_modules`, `command -v bun`, `command -v flutter`, `command -v dart` | node_modules and bun present; Flutter/Dart absent. |

No build, browser rerun, connected-service request, Flutter test, deployment, commit, push, or attachment overwrite was performed.

## 7. Required remediation before PASS

1. Bind runtime evidence to the actual audited revision at runtime; remove the hardcoded `4c2b42d…` default and reject/display `unknown` when source identity cannot be established.
2. Separate offline digest records from Ed25519-attested records in the data model. Never assign `L5_VERIFIED` or call a digest an Ed25519 signature when signing failed.
3. Make the authoritative verifier produce a typed evidence object consumed by presentation; do not allow arbitrary callers to manufacture `verified` plus provenance fields.
4. Validate digest, signature, key identity/registry status, timestamp freshness, and source revision before showing a verified mark; add negative tests for fabricated provenance and misleading labels.
5. Expand release hashes/manifests or a signed attestation to cover the source/runtime revision needed to reproduce the evidence.
6. Treat desktop browser evidence as a local lane only until a fresh browser run tied to `10d08ce…`, context-loss exercise, mobile/native build, and enterprise integration evidence are available.

**Conclusion:** local checks and fail-closed unit coverage are real and reproducible, but the authoritative evidence chain is not trustworthy enough for enterprise integration acceptance. Recovery/release readiness remains incomplete.
