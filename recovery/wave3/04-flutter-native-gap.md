# Wave 3 Audit — Flutter / Native Gap

- **Workstream ID:** `04-flutter-native-gap`
- **Repository:** `/tmp/BadGirls-independent`
- **Requested baseline / audited HEAD:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`
- **Audit mode:** read-only inspection. No source artifact was imported or rewritten; no credentials, commits, pushes, deployments, or existing attachments were changed.
- **Overall status:** **BLOCKED**

## Executive finding

The baseline contains nine current Dart files under `lib/` and one Dart test file, but it is a TypeScript/Vite repository rather than a buildable Flutter package. There is no root `pubspec.yaml`, `pubspec.lock`, Flutter platform tree, native build configuration, native shared library, model artifact, or executable Dart/Flutter toolchain in this environment. Consequently, current Dart imports and FFI declarations cannot be analyzed, resolved, built, or run as Flutter code here.

The preserved artifact at `recovery/attachments/liquid_os_dart_flutter_codebase.txt` is external-copied text, not an imported project. It contains useful claim/source material but also direct evidence of non-operational paths: NNAPI initialization returns success without binding symbols, GGUF loading records a path without reading model bytes, token streaming emits hardcoded text, the KDF implementation is PBKDF2 while the output record is labeled `Argon2id-PBKDF2-HMAC-SHA256`, a Claude client defaults to `liquid_local_dev_token`, network failure fabricates a local GGUF response, and the air-gapped orchestrator logs success after delays without invoking forensic tools. These are defects or simulations, not native/runtime evidence.

The current Dart Ed25519 verifier uses the same challenge message convention as the TypeScript verifier for explicit signed messages (`payloadHash:nonce:timestampMs`) and accepts both raw and Ed25519 SPKI public keys. That source-level compatibility is **verified-local**, but Dart execution and cross-runtime parity are **configured-not-run / blocked** in this checkout. The TypeScript/Python tests do not execute the Dart sources; the chaos runner only checks Dart file presence.

## Evidence vocabulary

- **Verified-local:** directly observed in current checkout or preserved attachment bytes; this does not imply runtime/product readiness.
- **Claim-only:** stated by artifact/report prose without retained source and independently repeatable execution evidence.
- **Configured-not-run:** a CI/configuration path exists, but the relevant lane was not run.
- **Blocked:** required source, manifest, toolchain, native artifact, or device environment is absent.
- **Simulated:** hardcoded, delayed, fabricated, or fallback behavior stands in for the claimed operational implementation.
- **Unknown:** evidence is insufficient to decide; no value is inferred.

## Provenance and checkout state

`git rev-parse HEAD` returned the requested baseline `10d08ce92c4245a2f5a4971f3100f8d68086e42f` (exit 0). Initial status was `## main...origin/main` with only `?? recovery/wave3/`; this pre-existing untracked audit-output directory was preserved. The report itself is the requested new file in that directory.

Current source hashes recorded during inspection:

| Path | SHA-256 | Classification |
|---|---|---|
| `lib/data/gemini_byok_client.dart` | `50cd47f08fca33fbaeb693c5d699eb216b6dd448184db1ba0d7ea89d0a8c5529` | Path-backed current checkout |
| `lib/data/local_llm_service_impl.dart` | `dce5018e9ea4afd30e402a6498416a793368506c69a81c9c0277e5db69e79585` | Path-backed current checkout |
| `lib/domain/attestation.dart` | `63dfa434da608951db215d000248e64a3ec2425ebff616b14d25cf166aebfd5d` | Path-backed current checkout |
| `lib/domain/clue_manager.dart` | `dcf8750aea22490856df303c08705a64c89f352dc6a4e25b22b000f432a717ed` | Path-backed current checkout |
| `lib/domain/ed25519_verifier.dart` | `528b057f4db86479cd1dddf6ddd401ab4ff02aa52c45097df0f3556185dd0802` | Path-backed current checkout |
| `lib/domain/gen_ui_catalog.dart` | `73517f59363cd1c6b206e95713ebecfcd2d1e7d2dadeb6e7a762da5d94e2cea2` | Path-backed current checkout |
| `lib/domain/mercurysi_brain.dart` | `8d9d4aa77c7a0858283582f1ac845403d8fdb326fe1ee8e066840d539fc95954` | Path-backed current checkout |
| `lib/features/chat/dialogue_cubit.dart` | `2879488a8acdbb5ab52a8ba8c974a4b452ec4b635e5133ef1066acd52a30d2ad` | Path-backed current checkout |
| `lib/ui/widgets/liquid_glass.dart` | `e9eb91a69c65f7bd0aad366a1b39a25cfdef49a68a460a3f9138ed19ebdd6764` | Path-backed current checkout |
| `test/parity_test.dart` | not separately hashed in this audit | Current checkout test path |
| `recovery/attachments/liquid_os_dart_flutter_codebase.txt` | `aff1b28b4d23dc3c581c83f542b6237198c510ce6f454bb907826ebcbca12918` (21,138 bytes) | External-copied artifact; not imported |
| `.github/workflows/ci.yml` | `d1d344a8eda9bc5c86c0f89f959b9950ed176b2c97e6b58407d0d3cc7f7e92a8` | Current CI configuration |
| `bun.lock` | `9c8c2419b98c5628a2511df9dea4855d9bf8df89ba0974db292ca7e55b599116` | TypeScript dependency lockfile |

## Current Dart checkout

### Verified-local structure

- `find lib -type f -name '*.dart'` counted **9** Dart source files.
- `find test -type f` counted **1** test file: `test/parity_test.dart`.
- Current imports include `package:flutter/services.dart`, `package:flutter_secure_storage/flutter_secure_storage.dart`, `package:flutter_bloc/flutter_bloc.dart`, `package:flutter/material.dart`, `package:http/http.dart`, and `package:cryptography/cryptography.dart`.
- `package.json` is a React/Vite manifest. Its dependency list contains no Flutter/Dart packages. Its scripts run TypeScript, Python, and chaos checks only.
- `.github/workflows/ci.yml` conditionally runs `flutter-parity` only when `hashFiles('pubspec.yaml') != ''`; the same workflow explicitly reports `Flutter validation: NOT RUN` when the root manifest is absent (lines 42–73).

### Missing build/native inventory

A read-only `find` found no `pubspec.yaml`, `pubspec.lock`, `analysis_options.yaml`, `CMakeLists.txt`, Android/iOS platform manifests, Podfile, native `.so`/`.dylib`/`.dll`, AAR/framework, GGUF/TFLite/ONNX model, or other native/model artifact. `git ls-tree -r --name-only HEAD` found no relevant tracked Flutter/platform/native/model paths.

**Classification:** current Dart file presence is **verified-local**; a coherent Flutter package/build graph is **blocked**. The existing CI Flutter job is **configured-not-run**, not a pass.

## Current FFI and isolate implementation

`lib/data/local_llm_service_impl.dart` declares native typedefs for context initialization, prompt submission, and context freeing (lines 10–17), and probes `libmercurysi_llm.so`, `libmercurysi_llm.dylib`, or `mercurysi_llm.dll` (lines 37–51). It only looks up `llm_ffi_free_ctx`; the declared init and submit signatures are not resolved or called. No native library exists in the checkout. The class therefore has no verified native inference ABI, model ABI contract, ownership protocol, allocator contract, bounds contract, or platform packaging.

The isolate worker is explicitly described as a “stub” (lines 108–110). `_ffiWorkerEntry` splits the prompt on whitespace and sends each word as a token (lines 152–165); `streamInference` uses this worker or repeats the same prompt-token queue fallback (lines 170–201). This is deterministic tokenization/stream simulation, not evidence of LLM inference, GGUF loading, llama.cpp integration, NNAPI execution, or native callback streaming.

**Classification:** FFI declarations and fallback probing are **verified-local structure**; native ABI/runtime is **blocked**; token generation is **simulated**; no FFI execution test is present. The current chaos scenario named `flutter_dart_parity_artifacts` checks file presence only (the source reports “All 6 Dart parity & hardening files verified present”); it is not Dart/Flutter execution evidence.

## Preserved artifact findings (not imported)

The preserved artifact is a single external-copied text file. Its embedded `pubspec.yaml` section declares Flutter/Dart dependencies and names intended GGUF/NNAPI/A2D/Claude/plugin/automation/UI modules, but no separate files or lockfile are recovered in the checkout. The following findings are directly verified by artifact lines and must not be promoted to implementation claims:

### Native inference and model loading — simulated

At artifact lines 116–136, `initializeNnapi` claims to bind Android native symbols but only sets `_isInitialized = true` and returns `true` on Android; the desktop path also unconditionally sets the same flag and returns true. No symbol lookup or failure path is implemented in the excerpt. At lines 138–149, `loadGgufModel` stores `filePath` and quantization but does not open, validate, map, or load model bytes. At lines 151–171, `generateTokensStream` emits a fixed four-chunk response after 35 ms delays and states that production native callbacks are future work. This is **simulated**, not native inference or hardware-accelerated execution.

### Crypto mismatch — defect / security blocker

At artifact lines 253–267, `deriveMasterKey` constructs `Pbkdf2(macAlgorithm: Hmac.sha256(), iterations: 32000, bits: 256)`. At lines 288–294, the returned record labels the KDF `Argon2id-PBKDF2-HMAC-SHA256`. The implementation shown is PBKDF2 only; it does not execute Argon2id. The label is therefore contradictory and can cause consumers/auditors to believe Argon2id protection exists when it does not. The artifact also labels the method “Argon2id / PBKDF2” without a selectable algorithm or versioned wire contract. **Classification: verified-local defect in preserved source; operational crypto acceptance blocked.**

The current checkout’s Dart `Ed25519AttestationVerifier` (lines 123–126) builds the explicit challenge message as `$payloadHash:$nonce:${timestampMs ?? 0}` when no signed message is supplied, and accepts raw 32-byte or SPKI DER public keys. TypeScript source and tests use the same challenge form (`src/domain/attestation.ts:509`, `src/domain/parity.test.ts:135`). This is **verified-local source compatibility**, not a successful Dart run; `cryptography` cannot be resolved without the absent Flutter manifest/toolchain.

### Development token and fallback behavior — security defects

At artifact lines 398–414, `Claude35MessagesClient` defaults `apiKey` to the literal `liquid_local_dev_token`. At lines 438–454, every `DioException` enters an automatic “air-gapped offline emulation fallback” that fabricates a UUID-like response, fixed token usage, and the claim that the request was processed locally via a GGUF NNAPI engine. No GGUF call is connected to this client in the shown code. This default token must not be shipped as a credential, and the fallback must not be treated as proof of offline inference or successful Claude-compatible execution. **Classification: verified-local security defect and simulated fallback.**

### Automation success fabrication — simulated

At artifact lines 545–563, `TaskOrchestrator.runAirGappedPipeline` logs each requested step, waits 120 ms, and appends `Completed with status 0 (Success). Output encrypted.` It returns `status: 'SUCCESS'` and `isAirGapped: true` without invoking Ghidra, IDA Pro, Frida, a local GGUF engine, cryptographic sealing, or checking output. The source comment itself calls the path simulated. **Classification: verified-local simulation; success/air-gap claims are unsupported.**

### Artifact dependency boundary

The artifact’s dependency declarations are **configured-not-run** only. No artifact `pubspec.lock`, Flutter platform project, native target, model bytes, FFI symbol implementation, Drift schema, generated DAO, GBNF grammar, device test, or build output is retained here. The artifact remains external-copied and must not be imported as operational code under this audit.

## BYOK and fallback behavior in current checkout

The current checkout has a distinct `lib/domain/mercurysi_brain.dart` router. It stores Gemini/Open keys through `FlutterSecureStorage` and sends them as `x-byok-gemini-key` / `x-byok-open-key` headers (lines 100–148 and 164–180). It catches platform storage errors and records a degraded vault status (lines 125–149); this is a source-level fallback state, not runtime evidence. `lib/data/gemini_byok_client.dart` validates the path prefix and only forwards a format-valid BYOK key to same-origin requests (lines 39–50). No current-checkout development token was found in these Dart files. Nevertheless, the code cannot be built or tested without the missing Flutter dependency graph.

The current web TypeScript app has unrelated offline/local fallback paths (for example `src/App.tsx`), but those are not evidence of the preserved artifact’s native fallback and were not conflated with it.

## Test and execution status

### Executed successfully

- `git rev-parse HEAD`: exit **0**, exact requested baseline.
- `python3 -m py_compile mercurysi_core.py`: exit **0**. This checks Python syntax only and does not validate Dart/Flutter/native behavior.
- Read-only inventory, grep, hashing, and source inspection commands: exit **0** unless explicitly noted below.

### Not executable / blocked

- `command -v flutter`: exit **1** (not installed).
- `command -v dart`: exit **1** (not installed).
- `flutter --version`: exit **127**, `flutter: command not found`.
- `dart --version`: exit **127**, `dart: command not found`.
- `flutter pub get`, `flutter analyze`, `flutter test`, and native/device builds were not run because both the toolchain and root `pubspec.yaml` are absent.
- No FFI library load, symbol lookup, ABI call, GGUF load, NNAPI run, secure-storage operation, or device test was run.

The existing `test/parity_test.dart` is a configured test path in source, but it is **configured-not-run / blocked**. Existing TypeScript/Python parity and chaos evidence, if any, does not establish Dart execution. No current command result proves the preserved artifact or current Dart checkout compiles.

## Defects and discrepancies

1. **No Flutter package manifest:** current Dart imports have no root `pubspec.yaml` or lockfile; dependency resolution/build is blocked.
2. **No native build graph:** no Android/iOS platform project, CMake/build target, packaged library, exported symbol implementation, or ABI version contract exists.
3. **Uncalled FFI declarations:** current `LlmInitCtxNative` and `LlmSubmitPromptNative` are declared but not resolved/called; only a free-context symbol is looked up when a library happens to load.
4. **Current local LLM path is a stub:** the isolate emits whitespace-separated prompt tokens rather than model output; native library absence silently falls back.
5. **Artifact NNAPI false-positive initialization:** preserved artifact marks NNAPI initialized without binding or checking native symbols, including on desktop.
6. **Artifact GGUF non-load:** model loading records a path/quantization but does not load model bytes or validate the file.
7. **Artifact hardcoded inference:** fixed delayed chunks claim hardware tensor execution and zero leakage; this is simulation.
8. **PBKDF2/Argon2id mismatch:** PBKDF2-HMAC-SHA256 is labeled `Argon2id-PBKDF2-HMAC-SHA256`; algorithm identity/version and KDF parameters are not an honest interoperable contract.
9. **Development token default:** `liquid_local_dev_token` is embedded as a default API key in the preserved client.
10. **Fabricated offline fallback:** network errors return a successful-looking local GGUF response without invoking a local engine, conflating fallback UI with inference evidence.
11. **Fabricated automation success:** delayed logs return `SUCCESS`, encrypted-output, and air-gapped claims without tool execution or output verification.
12. **No persistence/native/model contracts:** no Drift schema, model manifest/hash, GBNF grammar, allocator/ownership contract, or device evidence was found.
13. **Parity claim boundary:** current Dart/TypeScript message conventions are source-compatible for inspected challenge messages, but there is no executed Dart result; presence-based chaos checks must not be labeled parity execution.
14. **CI conditional gap:** Flutter validation is skipped when `pubspec.yaml` is absent; a passing web/TypeScript lane would not prove Flutter/mobile/native readiness.

## Evidence disposition by requested area

| Area | Evidence | Status |
|---|---|---|
| Preserved Dart artifact identity | External-copied file, 21,138 bytes, SHA-256 recorded above | Verified-local provenance; not imported |
| Current Dart checkout | 9 `lib/` files and 1 test file | Verified-local structure |
| Current Flutter build | No root manifest/toolchain | Blocked; configured-not-run in CI |
| Current imports/dependencies | Flutter/external package imports, no manifest | Verified-local imports; dependency resolution blocked |
| Native ABI/FFI | Typedefs/probing only; no library or target | Blocked; current stream simulated |
| Artifact NNAPI/GGUF | Unconditional init, path-only load, hardcoded chunks | Simulated; unsupported as runtime evidence |
| Crypto algorithm | Current Ed25519 message convention source-compatible; artifact KDF label mismatched | Source compatibility verified-local; KDF defect; execution blocked |
| Development token | `liquid_local_dev_token` in preserved artifact | Verified-local security defect |
| Fallback behavior | Artifact fabricates offline response; current Dart FFI has deterministic token fallback | Simulated; must not imply local inference |
| Automation | Delayed status-0 logs and `SUCCESS` return | Simulated; unsupported execution claim |
| Device/performance validation | No device/build/runtime artifact | Blocked / unknown |

## Required recovery before acceptance

1. Recover the authoritative Flutter project as separate files with a pinned `pubspec.lock`, exact Flutter/Dart versions, and package identity.
2. Recover Android/iOS platform projects, native source, CMake/Gradle/Pod configuration, exported ABI headers/symbol list, library hashes, and ownership/threading/error contracts.
3. Replace all simulation paths with fail-closed behavior or explicitly labeled test doubles; do not return successful model/automation results when no engine/tool ran.
4. Resolve the KDF specification: choose Argon2id or PBKDF2, label records accurately, version the record, and provide independent known-answer vectors and migration behavior.
5. Remove the development token default; require explicit injected credentials and test secret absence/redaction.
6. Add model manifest/hash validation, actual GGUF load evidence, NNAPI/CPU capability reporting, and bounded stream/abort/error tests.
7. Run `flutter pub get`, `flutter analyze --fatal-infos`, `flutter test test/parity_test.dart`, native builds, and physical Android/iOS lanes in a provenance-bound environment; retain command output and artifacts.
8. Add tests proving fallback status is distinguishable from verified local inference and that orchestration status reflects actual tool exit/output, not delays.

## Verdict

The strongest defensible result is **partial source evidence with a blocked Flutter/native lane**. The current checkout demonstrates Dart-shaped domain and FFI code, and source inspection finds an Ed25519 challenge convention aligned with TypeScript. It does not demonstrate a buildable Flutter app, native ABI, GGUF/NNAPI runtime, device execution, secure-storage operation, or production-safe fallback. The preserved artifact contains explicit simulations and security defects and remains external-copied only. No PASS or release-readiness claim is supported for this workstream.
