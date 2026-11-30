# Second-Pass Completeness and Protocol 600 Discrepancy Report

**Audit scope:** `/tmp/BadGirls-independent`, baseline commit `4c2b42dffaf915479208077cc4db29e99831e676`, inherited task summary, accessible attachments `Pasted_content_02.txt` and `Pasted_content_03.txt`, and the prior independent audit copied into `recovery/attachments/`. This is not a complete export of the prior conversation or any external DeepSeek history; those sources are unavailable in this continuation.

**Verdict:** `partial-evidence-backed-recovery-not-complete`.

The Protocol 600 attachment is preserved as an external source artifact. Its prose, counts, benchmark values, and “ZERO-STUB VERIFIED” banner are treated as claims unless independently backed by current files and repeatable command output.

## Ten required discrepancy categories

### 1. Source material not included

- The full Protocol 600 source corpus is not present; only the pasted attachment is available.
- The claimed “48 sources” are not individually attached or enumerated with stable identifiers.
- The alleged 600-node matrix, AST, compacted tuples, Firecrawl logs, raw/compacted byte measurements, and benchmark traces are absent.
- The physical `/workspace/artifacts/` directory and its 24-file input set are not available in this checkout.
- Historical CI run artifacts and complete prior conversation history are unavailable in this continuation.

**Status:** unresolved, attachment-preserved but source-incomplete.

### 2. Modules discussed but not represented

Protocol 600 names or implies the following modules that are absent or not evidenced in the current checkout:

- 600-node quantization matrix and six-cycle taxonomy.
- Firecrawl extraction/compaction engine.
- Quantized AST/schema pipeline.
- Four-pillar package-boundary enforcement.
- Drift DAOs and encrypted SQLite persistence.
- GGUF/LiteRT-LM model runtime.
- C++ llama.cpp/LiteRT-LM FFI bridge.
- GBNF grammar enforcement.
- Flutter 4 Impeller runtime.
- `step-gate.sh`.
- `verify-v2.sh`.
- 24-file physical release boundary audit.
- Public-key registry / telemetry anchor for the final VERIFIED lifecycle stage.

The checkout does contain ten Dart files covering related domain, attestation, dialogue, local-LLM, and Liquid Glass concepts, but that is not equivalent to the named module architecture.

**Status:** mostly absent or only conceptually overlapping.

### 3. Dependencies not mapped

`package.json` and `bun.lock` describe the TypeScript/Vite/React stack. Dart files import packages including `cryptography`, `flutter_bloc`, `flutter_secure_storage`, `http`, and Flutter libraries, but the checkout has no `pubspec.yaml` or Dart dependency lockfile. No C++ build manifest or model-runtime dependency declaration was found.

The attachment also names Firecrawl, Drift, llama.cpp, LiteRT-LM, GGML/GBNF, Impeller, SQLite encryption, and public-key registries without pinned versions, source revisions, or reproducible build configuration.

**Status:** TypeScript dependencies mapped; Dart/native/mobile dependencies unmapped.

### 4. Interfaces without contracts

The attachment describes feature package boundaries, DAOs, C-ABI signatures, isolate ports, ring buffers, encrypted tables, public-key registries, telemetry displays, and compact AST tuples. No versioned schema or contract package was found for these interfaces. The current repository’s TypeScript APIs and Dart source imports are not sufficient to establish the Protocol 600 contracts.

The Liquid Glass browser runtime does have a concrete local evidence shape in `src/design-system/liquid-glass/runtimeEvidence.ts`; this verifies only the WebGL laboratory contract, not Protocol 600’s mobile/native interfaces.

**Status:** WebGL evidence contract present; Protocol 600 mobile/native contracts missing.

### 5. Source files represented only by summaries

The following are summary-only or claim-only in the attachment:

- 600 matrix nodes.
- Firecrawl compaction implementation.
- Three-run performance benchmark.
- Byte-level compaction metrics, which contain blank or missing numeric fields in the pasted text.
- 24 physical files and their Merkle root.
- 18 Dart files claimed by the audit banner; only 10 Dart files are present in the current checkout.
- The final `VERIFIED` public-key anchor.

**Status:** summary-only; not recovered byte-for-byte.

### 6. Historical decisions omitted

The attachment does not preserve stable decision records, authorship, timestamps, version UIDs, or review approvals for the claimed taxonomy, performance targets, 120fps requirement, step limit, physical-file scope, or public-key anchoring policy. The inherited task summary preserves Liquid Glass implementation decisions but not the complete Protocol 600 decision history.

**Status:** unresolved historical provenance.

### 7. Contradictory specifications

- Protocol 600 claims a 600-node matrix and exact symmetry, but no matrix is present to calculate axiality or node counts.
- The attachment claims 18 Dart files and 24 non-empty release artifacts, while the current checkout contains 10 Dart files and no corresponding 24-file audit input set.
- The attachment claims a clean working tree in the NOT_RUN lifecycle stage, while the independently verified Material Laboratory work is intentionally local and uncommitted with expected changes.
- Protocol 600 describes mobile GPU/120fps execution, while the current operational evidence is desktop Chromium WebGL only.
- The attachment’s benchmark table contains blank mathematical symbols and incomplete byte metrics, so its numerical claims are not independently reproducible from the preserved text.

**Status:** contradictions retained; no silent reconciliation performed.

### 8. Missing tests and build configurations

Missing or unrun relative to Protocol 600:

- Flutter analyzer/test/build commands.
- `pubspec.yaml`-driven dependency resolution.
- Drift schema generation and migration tests.
- C++/FFI compilation and ABI tests.
- GGUF/LiteRT-LM inference tests.
- GBNF grammar conformance tests.
- Impeller/mobile frame pacing tests.
- `step-gate.sh` overflow test.
- `verify-v2.sh` physical-file and Merkle test.
- Firecrawl compaction benchmark reproduction.
- Physical mobile-device/browser matrix.

The current Liquid Glass path has fresh TypeScript, build, parity, hardening, chaos, and Chromium runtime evidence, but those checks do not cover the missing Protocol 600 lanes.

**Status:** substantial missing coverage.

### 9. Reconstructed files

The following current files were created or modified during the Liquid Glass implementation and are not historical recovery of Protocol 600 source bytes:

- `src/components/LiquidGlassLabView.tsx` — reconstructed implementation.
- `src/design-system/liquid-glass/runtimeEvidence.ts` — reconstructed runtime evidence module.
- `src/tests/runtimeEvidence.test.ts` — newly authored regression test.
- `src/App.tsx`, `src/components/TopBar.tsx`, and `LiquidGlassRenderer.ts` — locally modified implementation.
- `evidence/*` — newly generated acceptance evidence.

The `recovery/` package itself is newly generated. The three files under `recovery/attachments/` are externally copied and hash-recorded, not reconstructed.

**Status:** provenance explicitly separated.

### 10. Claims of implementation or testing without evidence

Unsupported or not independently established from this checkout:

- “600-node quantization matrix” implementation.
- “Firecrawl compaction pipeline” implementation and benchmark.
- “ZERO-STUB VERIFIED” Protocol 600 release result.
- 120fps mobile inference claim.
- Physical Merkle root `0xdd4442709bc3022e...`.
- Public-key registry confirmation and telemetry broadcast.
- 18 Dart files / 24 release artifacts claim.
- Context-loss recovery pass for the WebGL laboratory; handlers exist, but no loss/restoration event was induced.

Supported by fresh local evidence:

- WebGL2 canvas, shader compilation, program linking, live scene rendering, six controls, pointer dispatch, frame telemetry, and fail-closed unknown evidence.
- TypeScript lint/build, 33 unit tests, parity, Python hardening, and 8/8 chaos scenarios.

## Recovery conclusion

The package recovers the accessible attachment bytes and current checkout inventory, and it preserves the distinction between current implementation, external copied source, summary-only claims, and unsupported claims. It does not establish complete Protocol 600 recovery or implementation. Further recovery requires the missing source corpus, historical task export, mobile/native build workspace, and physical-file audit artifacts.
