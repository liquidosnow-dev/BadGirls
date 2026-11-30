# Wave 3 Audit — Protocol 600 Recovery

- **Workstream ID:** `01-protocol600-recovery`
- **Repository:** `/tmp/BadGirls-independent`
- **Audited checkout HEAD:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`
- **Requested baseline:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`
- **Scope:** `recovery/` and all accessible packaged attachments, with targeted inspection of the checkout for Protocol 600 source and execution artifacts.
- **Audit mode:** read-only inspection. No source attachments, credentials, commits, pushes, deployments, or generated source artifacts were changed. This report is the explicitly requested output.
- **Overall status:** **BLOCKED**

## Executive finding

The accessible package preserves an attachment-backed Protocol 600 specification and a deliberately non-fabricating taxonomy summary. It supports the following narrow observations:

- The attachment claims **six cycles**, **four pillars**, and **600 total nodes**.
- The preserved machine-readable taxonomy records the claimed structure as six cycles of 100 nodes and four pillars of 25 nodes per cycle.
- **Zero node-level records are present** (`observedNodeRecords: 0`; observed cycle nodes sum to 0).
- Axiality, byte-compaction ratio, and latency-differential formulas are explicitly **UNKNOWN** or incomplete.
- Benchmark tables and a “ZERO-STUB VERIFIED” banner exist only as attachment prose; their raw inputs, engine source, logs, and reproducible outputs are absent.
- The referenced `step-gate.sh`, `verify-v2.sh`, `case_001.json`, 24-file physical release set, and Protocol 600-specific benchmark artifacts are absent from the audited checkout/package.

Therefore this audit does **not** verify a six-cycle/four-pillar/600-node implementation, formulas, benchmark, or physical audit result. The strongest defensible conclusion is partial, claim-preserving recovery blocked on missing authoritative source and execution evidence.

## Evidence vocabulary used

- **Verified-local:** directly inspected or executed against bytes in this checkout/package; does not imply broader product readiness.
- **Claim-only:** stated in an attachment or report without retained source/output sufficient to reproduce it.
- **Configured-not-run:** a declaration or configuration is present, but the relevant execution was not run or its output is not retained.
- **Blocked:** the required source, tool, input, or environment artifact is absent, so the requested verification cannot be performed.
- **Simulated:** code/prose describes fallback, hardcoded, delayed, or fabricated success behavior rather than the claimed operational path.
- **Unknown:** evidence is insufficient to decide, including incomplete formulas or missing node identity.

## Accessible evidence inventory

The recovery package contains six copied attachments, each retained and hashable:

| Packaged path | SHA-256 | Evidence role |
|---|---|---|
| `recovery/attachments/Pasted_content_02.txt` | `427e925554cfbfdefe41f638b498e800df4a9b39feb90c144003506035c88493` | External-copied specification/claim text; no useful node-level records or benchmark inputs recovered |
| `recovery/attachments/Pasted_content_03.txt` | `8fee0dfdc0dd9397e4d891561ec072f43c15b3d84fd1d58ead0a0ba44116d34f` | External-copied Protocol 600 specification and claimed benchmark/physical-suite output |
| `recovery/attachments/LiquidOS_Liquid_Glass_Independent_Audit.md` | `c22223436796af3a95545f582b0e140b2d7041da095b3f55a124158b74fbdab4` | Separate Liquid Glass audit; not evidence of Protocol 600 node recovery |
| `recovery/attachments/Pasted_content_04.txt` | `117d6ea04154c2676a081f59172e90c98d721832cef07483f37ac96c1fbba623` | Founder execution order; explicitly requests Protocol 600 audit and prohibits fabricated nodes |
| `recovery/attachments/Pasted_content_05.txt` | `6d50e35f1607771b0b7ffe84d1f6e77e69f6321afa58d87b74ac0b82040a0d2f` | Wave 2 directive; requires extraction of available records only and UNKNOWN for missing nodes/formulas |
| `recovery/attachments/liquid_os_dart_flutter_codebase.txt` | `aff1b28b4d23dc3c581c83f542b6237198c510ce6f454bb907826ebcbca12918` | Pasted Dart/Flutter artifact; not separate checkout files, not built, contains simulated/fallback paths |

The package’s `recovery/RECOVERY_MANIFEST.json` says six unique attachment paths and records the same attachment hashes. Complete prior conversation history, external DeepSeek history, and the Protocol 600 source corpus beyond the copied text are explicitly inaccessible.

## Six-cycle and four-pillar records

### Verified-local facts

`recovery/protocol600-taxonomy.json` is valid JSON and has SHA-256:

`c0feef57a4cab772efe95e85fc641a264d0e1b22feb936a523f9552c10f7d43a`

Its preserved fields are:

- `claimedTotalNodes = 600`
- `observedNodeRecords = 0`
- `cycle_count = 6`
- claimed cycle sum = `600` (`6 × 100`)
- observed cycle sum = `0`
- `pillar_count = 4`
- claimed pillar allocation = `4 × 25 = 100` nodes per cycle
- all six cycles have `observedNodeCount = 0`
- all four pillars have `observedNodeRecords = 0`

The six claimed cycle labels are present: Master System Thoughts; Sub-Agent Execution Tasks; Atomic Sub-Agent Invariants; Quantized-Agent Principles; Atomic Quantized Directives; and Sub-Atomic Quantized Rules. The four claimed pillar labels are present: Monorepo Architecture & FFCA; Offline Data Persistence & State Isolation; On-Device LLM Inference & Native FFI Isolate Streaming; and Zero-Trust Attestation, Agent Steering & Governance.

These are **verified-local records of what the taxonomy file says**, not verification that the underlying 600 nodes exist.

### Claim-only / blocked conclusions

`recovery/attachments/Pasted_content_03.txt` claims that the six cycles each contain 100 nodes, that each cycle is distributed 25 nodes per pillar, and that the physical suite passed five suites. The attachment contains no individual node IDs, node payloads, typed tuples, AST records, source matrix, or raw physical workspace. The package’s own taxonomy correctly retains the claims while setting observed records to zero.

No file named or structurally identifiable as a Protocol 600 node corpus, AST tuple dataset, 600-node matrix, or six-cycle/pillar implementation was found outside `recovery/` and dependency/build output. The only JSON with Protocol 600 taxonomy fields is the zero-record taxonomy summary itself.

**Classification:** six-cycle/four-pillar labels are **verified-local as claims**; 600-node existence and attribution are **claim-only / blocked**; node-level status is **UNKNOWN**, not PASS.

## Formula and benchmark audit

### Formula status

The taxonomy records:

- `axiality`: `UNKNOWN: formula rendering is incomplete in the attachment`
- `byteCompactionRatio`: `UNKNOWN: numeric inputs omitted`
- `latencyDifferential`: `UNKNOWN: symbolic fields omitted`

`Pasted_content_03.txt` visibly contains blank mathematical symbols and incomplete byte metrics in the axiality and byte-compaction sections. It names benchmark quantities and presents a three-run table, but does not preserve executable benchmark input/output files or a compaction engine implementation.

**Classification:** formulas are **UNKNOWN**; no numerical formula verification was possible.

### Benchmark claims

The attachment claims baseline, Run 1, Run 2, and Run 3 token/latency values and a three-run Firecrawl compaction benchmark. It also claims a byte-level compaction result. No Firecrawl source, benchmark driver, dataset, raw output, environment record, or logs are present in the accessible package. The checkout contains no Protocol 600 benchmark artifact. Generic filenames found under application/dependency code (for example `gen_ui_catalog`) are unrelated and were not treated as evidence.

**Classification:** benchmark table is **claim-only**; benchmark execution is **blocked**; no benchmark result is verified-local.

### Physical verification claims

The attachment claims:

- recursive graph reachability: 7 nodes reachable;
- static AST/monorepo audit: 18 Dart files;
- step-gate overflow check: PASS with `STATUS=BLOCKED`;
- physical Merkle digest beginning `0xdd4442709bc3022e...`;
- release boundary: 24/24 non-empty files;
- overall “ZERO-STUB VERIFIED”.

The referenced `step-gate.sh`, `verify-v2.sh`, and `case_001.json` are absent. The 24-file physical input set and raw command output are absent. No independently repeatable result can be obtained from the preserved prose.

**Classification:** all five physical-suite results and the banner are **claim-only**; rerun is **blocked**.

## Attachment implementation evidence

`recovery/attachments/liquid_os_dart_flutter_codebase.txt` is an external copied pasted artifact, not a set of separate source files in the checkout. Existing package reports identify the following issues:

- declared Flutter/Dart configuration is **configured-not-run**;
- GGUF/NNAPI initialization uses a desktop fallback and does not bind a native runtime;
- model loading records path/quantization but does not load model bytes;
- token streaming emits predetermined chunks and is **simulated**;
- air-gapped task orchestration delays and returns successful logs without invoking the named tools and is **simulated**;
- no native target, ABI, bound symbols, model artifact, lockfile, or Flutter build/test output is present.

This artifact can provide intended architecture context for pillars 1–3, but it cannot substantiate Protocol 600 node records, mobile execution, or 120fps benchmarks.

## Provenance and repository defects

1. **Manifest baseline mismatch:** actual `git rev-parse HEAD` is the requested `10d08ce92c4245a2f5a4971f3100f8d68086e42f`, while `recovery/RECOVERY_MANIFEST.json` records `scope.baseline_commit = 4c2b42dffaf915479208077cc4db29e99831e676`. The manifest is therefore not an exact baseline identity record for this audit checkout.
2. **Summary/source conflation risk:** attachment prose contains strong implementation and pass language, but no node-level source or raw run evidence. It must remain claim-only.
3. **Formula incompleteness:** the attachment’s mathematical symbols/inputs are omitted or blank, preventing axiality, compaction ratio, and latency differential calculations.
4. **Physical audit input absence:** the 24-file set, step-gate, verify-v2, graph fixture, and Merkle output source are missing.
5. **Scope limitation:** complete prior history and external project history are unavailable; attachment provenance is copied and hash-preserved, not independently authenticated to its original author/session.

## Required evidence to unblock

- authoritative six-cycle/four-pillar matrix with stable node IDs and complete node payloads;
- source/version identity for the matrix and any AST/tuple schema;
- complete axiality, byte-compaction, and latency-differential formulas with numeric inputs;
- Firecrawl compaction engine source, pinned dependencies, benchmark driver, inputs, raw outputs, and environment details;
- `step-gate.sh`, `verify-v2.sh`, `case_001.json`, all 24 physical input files, and raw command logs;
- independently reproducible Merkle computation and any public-key/registry anchor;
- corrected manifest baseline identity and accessible historical provenance sufficient to compare source bytes.

## Commands executed and exit codes

All commands were run from `/tmp/BadGirls-independent` and were read-only except creation of this requested report.

| Command | Exit |
|---|---:|
| `git status --short --branch` | 0 |
| `git rev-parse HEAD` | 0 |
| `find recovery -maxdepth 6 -type f -printf '%p\\t%s bytes\\n' \| sort` | 0 |
| `grep -RInE -i '600|six[- ]cycle|six cycle|four[- ]pillar|four pillar|benchmark|formula|node|protocol|pass|test|run|simulat|configured|blocked' recovery` | 0 |
| Python JSON load/print of `RECOVERY_MANIFEST.json`, `SOURCE_INVENTORY.json`, and `protocol600-taxonomy.json` | 0 |
| `find recovery -type f ... \| xargs -0 sha256sum` | 0 |
| `find recovery -type f ... \| xargs -0 wc -l` | 0 |
| `git cat-file -t 10d08ce92c4245a2f5a4971f3100f8d68086e42f` | 0 |
| Python read of manifest baseline | 0 |
| Protocol-named file search excluding `recovery/` (dependency/build noise was listed) | 0 |
| Python taxonomy arithmetic/assertion check | 0 |
| JSON node-shaped record grep | 0 (no matches; guarded with `|| true`) |
| Benchmark-like file search | 0 |
| `nl -ba recovery/attachments/Pasted_content_03.txt` | 0 |
| Formula/benchmark grep in `Pasted_content_02.txt` | 0 (no matches; guarded with `|| true`) |
| Search for `step-gate.sh`, `verify-v2.sh`, `case_001.json` | 0 (no matches) |
| `find evidence -maxdepth 2 -type f ...` | 0 |

No Protocol 600 test, benchmark, build, or physical audit command was run because the required source/input artifacts are absent. Existing retained Liquid Glass evidence under `evidence/` was not reclassified as Protocol 600 evidence.

## Verdict

**BLOCKED.** The package is useful and internally consistent as a non-fabricating recovery summary, but it does not contain attributable six-cycle, four-pillar, 600-node records or independently runnable formulas/benchmarks. The 600-node total, physical-suite passes, and benchmark values remain claims only. No nodes have been invented or promoted from claims to verified evidence.
