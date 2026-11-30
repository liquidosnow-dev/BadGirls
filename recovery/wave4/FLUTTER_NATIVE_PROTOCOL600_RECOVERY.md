# Flutter/Native and Protocol 600 Source Recovery

**Scope:** targeted recovery on the isolated `wave3/evidence-provenance-repair` candidate. No application source was integrated, no credentials changed, and `main` was not modified.

## Recovery result

The accessible external archive `/tmp/bad_girls_archive/bad_girls_chat` contains a recoverable Flutter/Dart source tree. Twenty-nine files were copied byte-for-byte into `recovery/external/flutter-native/bad_girls_chat/` and recorded in `RECOVERED_SOURCE_MANIFEST.json` with size and SHA-256 hashes.

The recovered set includes:

- `pubspec.yaml` and `analysis_options.yaml`;
- 18 Dart source files covering dialogue entities, contracts, engine, presentation, storage, attestation, JCS, Merkle rollup, and local-LLM service boundaries;
- two story fixtures (`case_001.json`, `case_002.json`);
- `attestation_manifest.json`;
- one Dart test (`test/dialogue_engine_test.dart`);
- `tools/verify_v2.py`;
- `scripts/step-gate.sh` and `scripts/verify-v2.sh`;
- `README.md`.

These files are **external-copied, not integrated**. Their recovery establishes source availability and provenance, not Flutter/native release acceptance.

## Recovered-source validation

The available Python structural verifier was run from the copied source root:

- 24 required physical files: PASS;
- zero-stub audit: PASS;
- story graph: PASS — `case_001` 12/12 reachable nodes and `case_002` 8/8 reachable nodes;
- Dart structural and FFCA checks: PASS;
- domain-separated Merkle manifest: PASS;
- 17 checks passed;
- recorded Merkle root: `0xe7cd976b0cccc44b4eb3d97d892acdf7bf331951a9bd679e79a4cc3b5edeada4`.

The mechanical step gate was also exercised: steps 1–3 were accepted and step 4 was correctly blocked with `turn overflow at 3 steps`.

These are Python/structural and shell-gate results. They do not prove Dart compilation, Flutter execution, native ABI loading, or device behavior.

## Flutter/native boundary

The recovered archive still lacks:

- `pubspec.lock`;
- Flutter platform directories and manifests for Android/iOS or other targets;
- Gradle, CocoaPods, CMake, JNI, or native build configuration;
- native shared libraries, exported ABI headers/symbol lists, or ABI/version contracts;
- GGUF/TFLite/ONNX model bytes and model manifests;
- Flutter/Dart toolchains in this environment (`flutter` and `dart` were not installed);
- Flutter analyze/test/build output or physical-device evidence.

Therefore the Flutter/native workstream is now **partial source recovery / configured-not-run / blocked for operational acceptance**. The recovered `pubspec.yaml` provides a dependency declaration, but dependency resolution remains unverified because no lockfile or toolchain is retained.

## Protocol 600 boundary

The recovered archive contains 20 story graph node records across the two fixtures. Those are story nodes, not Protocol 600 node records. No Protocol 600 taxonomy, six-cycle matrix, four-pillar allocation, typed AST tuple corpus, Firecrawl source, benchmark driver, raw benchmark payloads, formula inputs, physical 24-file release set, or Protocol 600-specific logs were recovered.

The existing `recovery/protocol600-taxonomy.json` remains truthful: `claimedTotalNodes` is 600, while `observedNodeRecords` is 0 and axiality/compaction/latency formulas remain `UNKNOWN`. The recovered story fixtures must not be counted toward 600.

Protocol 600 therefore remains **BLOCKED** and **claim-only for the 600-node/benchmark/physical-suite assertions**.

## Required next source inputs

1. Recover `pubspec.lock` and exact Flutter/Dart version metadata.
2. Recover Android/iOS project trees, native source, build files, ABI headers, exported symbols, library hashes, ownership/threading/error contracts, and model artifacts.
3. Run `flutter pub get`, `flutter analyze --fatal-infos`, `flutter test`, native builds, and physical Android/iOS lanes in a provenance-bound environment.
4. Recover the authoritative Protocol 600 node matrix with stable IDs and complete payloads.
5. Recover the Protocol 600 schema/formulas, Firecrawl client and lockfile, benchmark driver, URL/input manifest, raw outputs/logs, and the 24-file physical release set.
6. Recompute and retain node-level, formula, benchmark, and Merkle evidence from those recovered bytes.

## Verdict

**Partial source recovery achieved. Operational Flutter/native acceptance and Protocol 600 recovery remain blocked. No unsupported capability or story-node count is promoted to Protocol 600 evidence.**
