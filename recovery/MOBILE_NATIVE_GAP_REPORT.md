# Mobile / Native Implementation Gap Report

## Evidence-backed current state

The checkout contains ten Dart files under `lib/` plus `test/parity_test.dart`. They include domain attestation/JCS/Merkle logic, Ed25519 verification, dialogue state, a local LLM service abstraction, BYOK handling, and a Liquid Glass widget. The current repository also contains a TypeScript implementation of related security primitives and the verified WebGL laboratory.

The newly supplied external artifact adds a declared Flutter `pubspec.yaml` and seven embedded Dart file sections for GGUF/NNAPI, an encryption vault, a Claude-compatible client, plugins, automation, and chat UI. These are copied into the recovery package and audited separately, but they are not separate files in the checkout and have not been built or tested.

## Missing build and dependency boundary

No `pubspec.yaml`, Dart lockfile, Flutter project manifest, Drift schema, generated DAO code, CMake/build configuration, native library target, GGUF model artifact, LiteRT-LM integration, or GBNF grammar source was found. Dart imports reference Flutter and external packages, but dependency resolution cannot be established from the checkout alone. A coherent Flutter build therefore cannot be declared.

## Gap classification

| Area | Current evidence | Status |
|---|---|---|
| Feature-first package boundaries | Artifact names modules, but no package-level boundary manifest or separate checkout files | BLOCKED |
| Offline persistence | Storage abstractions exist in the broader project, but no Drift schema/build | NOT VERIFIED |
| Encrypted tables | No reproducible schema or encryption configuration found | NOT VERIFIED |
| Isolate streaming | Artifact exposes a stream API but emits hardcoded delayed chunks | SIMULATED / NOT VERIFIED |
| Native FFI | Artifact imports `dart:ffi`, but no native target, ABI, or bound symbols | BLOCKED |
| GGUF/LiteRT-LM | GGUF/NNAPI names are present; no model/runtime artifacts and no LiteRT-LM | PARTIAL STRUCTURE ONLY |
| GBNF constraints | No grammar artifacts or execution test found | MISSING |
| Impeller/mobile rendering | No Flutter build/device evidence | NOT RUN |
| 120fps qualification | No physical-device measurements | NOT VERIFIED |

## Decision

Do not import the pasted artifact as operational code yet. The smallest defensible next step is to obtain or recover its separate files, lockfile, native build targets, model/runtime revisions, encryption specification, and device test artifacts, then review an architecture proposal before implementation. In particular, review the PBKDF2/Argon2id label mismatch, development API token default, hardcoded inference stream, and simulated automation success path before any integration.
