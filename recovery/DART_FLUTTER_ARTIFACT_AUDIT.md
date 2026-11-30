# Supplied Dart/Flutter Artifact Audit

**Artifact:** `attachments/liquid_os_dart_flutter_codebase.txt`  
**SHA-256:** `aff1b28b4d23dc3c581c83f542b6237198c510ce6f454bb907826ebcbca12918`  
**Provenance:** external copied attachment; not imported into the working checkout.

## What the artifact adds

The attachment contains a `pubspec.yaml` section and seven embedded Dart file sections:

1. `lib/core/engine/gguf_nnapi_engine.dart`
2. `lib/core/security/a2d_encryption.dart`
3. `lib/api/claude_35_client.dart`
4. `lib/plugins/plugin_manager.dart`
5. `lib/automation/task_orchestrator.dart`
6. `lib/ui/chat/liquid_chat_screen.dart`
7. The configuration section itself

It supplies a declared dependency list for Flutter, `ffi`, `path_provider`, `path`, `cryptography`, `flutter_secure_storage`, `pointycastle`, `crypto`, `dio`, `http`, `uuid`, `flutter_bloc`, `equatable`, `intl`, `flutter_markdown`, and `lucide_icons`. It also names assets under `assets/models/` and `assets/plugins/`.

This partially improves the dependency inventory and makes the intended mobile/native module boundaries more concrete. It does not establish that these files exist as separate files in a repository, compile together, or pass tests.

## Evidence classification

| Area | Finding | Status |
|---|---|---|
| Flutter SDK constraints | Declared as Dart `>=3.3.0 <4.0.0` and Flutter `>=3.19.0` | CONFIGURED IN ATTACHMENT; NOT RUN |
| GGUF/NNAPI engine | API-shaped class and enums are present | STRUCTURE ONLY |
| Native inference | No C++ symbols, dynamic library, ABI, or model loader; desktop path sets initialized true | NOT VERIFIED |
| Token streaming | Returns hardcoded chunks after delays; comment says production callback is future work | SIMULATED; NOT OPERATIONAL |
| Encryption vault | AES-GCM/PBKDF2-shaped code and record schema present | NOT RUN; CRYPTO REVIEW REQUIRED |
| KDF labeling | Code uses PBKDF2 but labels record `Argon2id-PBKDF2-HMAC-SHA256` | CONTRADICTION / SECURITY REVIEW REQUIRED |
| Key storage | `FlutterSecureStorage` field exists but is not used to persist a master key in the shown methods | INCOMPLETE |
| Claude client | HTTP client and response types present | NOT RUN |
| API secret boundary | Default `apiKey` is `liquid_local_dev_token` and fallback fabricates a local response | SECURITY BLOCKER / SIMULATED FALLBACK |
| Plugin manager | Lifecycle interface and registry present | STRUCTURE ONLY; NO PLUGIN IMPLEMENTATIONS |
| Task orchestrator | Logs delayed steps as success and labels execution air-gapped | SIMULATED; UNSUPPORTED CLAIM |
| Flutter UI | Chat screen is present | NOT RUN; no Flutter project available in checkout |
| Drift persistence | Not present in artifact | MISSING |
| LiteRT-LM / GBNF | Not present in artifact | MISSING |
| Step-gate / physical audit | Not present in artifact | MISSING |

## Important security and provenance observations

The artifact’s `GgufNnapiEngine.initializeNnapi` sets `_isInitialized = true` on the desktop fallback path without binding a native runtime. Its `loadGgufModel` records a path and quantization but does not load model bytes. `generateTokensStream` emits predetermined text and explicitly comments that production native callbacks are future work. These paths must not be represented as operational local inference or hardware acceleration.

The encryption code labels its KDF as `Argon2id-PBKDF2-HMAC-SHA256` while the implementation shown constructs `Pbkdf2` with HMAC-SHA256. This requires an explicit specification decision and security review before acceptance. The attachment also defines a development API token default and an automatic offline fallback that fabricates a response after network failure. Neither is acceptable as production secret handling or evidence of offline model execution.

`TaskOrchestrator.runAirGappedPipeline` delays for 120ms and returns successful encrypted-output logs without invoking Ghidra, IDA Pro, Frida, a GGUF engine, or cryptographic sealing. Its success status is therefore simulation output, not an execution result.

## Updated gap conclusion

The artifact fills part of the **documentation and intended dependency map** gap. It does not fill the **runnable Flutter project**, **native inference**, **Drift persistence**, **GBNF**, **device execution**, **step-gate**, **physical-file audit**, or **release evidence** gaps. It should remain external copied source until a real repository with separate files, lockfile, native targets, tests, and reproducible builds is supplied and independently verified.
