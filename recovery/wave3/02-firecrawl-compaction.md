# Wave 3 Audit — Firecrawl Extraction / Compaction

- **Workstream ID:** `02-firecrawl-compaction`
- **Repository:** `/tmp/BadGirls-independent`
- **Requested baseline/pushed commit:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`
- **Audited HEAD:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f` (verified locally)
- **Audit mode:** read-only inspection. No source, credentials, commits, pushes, deploys, or existing attachments were changed.
- **Overall status:** **BLOCKED**

## Executive finding

No Firecrawl extraction/compaction implementation, dependency declaration, configuration, URL list, benchmark driver, benchmark input, raw output, execution log, or reproducible ratio calculation is present in the tracked baseline or accessible workspace. The only directly relevant artifact is an externally copied prose attachment, [`recovery/attachments/Pasted_content_03.txt`](../attachments/Pasted_content_03.txt), SHA-256 `8fee0dfdc0dd9397e4d891561ec072f43c15b3d84fd1d58ead0a0ba44116d34f`, which claims a “Firecrawl Extraction & Compaction Engine” and a three-run benchmark. It does not preserve executable source, dataset, command output, environment details, or complete byte-level inputs.

The claim text includes token-volume and latency values for a baseline and Runs 1–3, but the byte-level section has omitted numeric fields and symbols. Those values are therefore **claim-only**, not verified measurements. No compaction ratio is reported here because the required raw and compacted byte inputs are absent; fabricating or deriving a ratio from incomplete prose would be unsound.

## Evidence classification

### Verified-local

The following facts were directly observed from accessible bytes and command output:

1. `git rev-parse HEAD` returned the requested baseline `10d08ce92c4245a2f5a4971f3100f8d68086e42f` with exit code 0.
2. `git ls-tree -r --name-only HEAD | grep -iE 'firecrawl|compact|extract|benchmark|crawl|scrap' | wc -l` reported `0` Firecrawl/compaction/extraction/benchmark/crawl/scrape-named tracked paths. The pipeline exited 0 because `wc` completed; no matching path was present.
3. `package.json` declares a TypeScript/Vite/React application and contains no Firecrawl package, extraction command, compaction command, or benchmark script. `bun.lock` likewise has no retained Firecrawl artifact by the targeted searches.
4. `.env.example` contains Gemini/OpenRouter-style variables only; no Firecrawl endpoint, API key, or crawl configuration is declared.
5. The accessible external archive `/tmp/bad_girls_archive` contains Flutter/story files including `pubspec.yaml`, `assets/story/case_001.json`, `scripts/step-gate.sh`, and `scripts/verify-v2.sh`, but a recursive Firecrawl/compaction/benchmark search returned no matches.
6. The relevant copied attachment exists at `recovery/attachments/Pasted_content_03.txt`, size 13,269 bytes, SHA-256 `8fee0dfdc0dd9397e4d891561ec072f43c15b3d84fd1d58ead0a0ba44116d34f`.
7. `recovery/protocol600-taxonomy.json` records `observedNodeRecords: 0`, `byteCompactionRatio: "UNKNOWN: numeric inputs omitted"`, `latencyDifferential: "UNKNOWN: symbolic fields omitted"`, and explicitly lists missing `Firecrawl source and logs` and `benchmark input/output files`.
8. The pre-existing report `recovery/wave3/01-protocol600-recovery.md` independently records that the Firecrawl source, benchmark driver, dataset, raw output, environment record, and logs are absent. That report is corroborating summary evidence, not a substitute for the missing source or run output.
9. Repository status before this report showed `## main...origin/main` and only the already-untracked `recovery/wave3/` directory. This audit did not clean or alter unrelated pending state.

### Claim-only

`recovery/attachments/Pasted_content_03.txt` claims, without retained execution evidence:

- A Firecrawl extraction/compaction engine traversing 600 nodes.
- Map/crawl, prose stripping, schema extraction, and audit-testing stages.
- A three-run progression with claimed token volumes of 90,000, 31,200, 9,000, and 6,000 tokens.
- Claimed token reductions of 0.00%, 65.33%, 90.00%, and 93.33%.
- Claimed cognition, hardware, total latency, and time-savings values for the baseline and Runs 1–3.
- A Python serialization/compaction execution over the 600-node matrix.

The attachment is preserved and hashable, so the existence of those statements is verified-local as **claim text**. The claimed engine execution and measurements are not verified-local.

### Configured-not-run

No Firecrawl configuration was found. Therefore there is no Firecrawl job that can honestly be labeled configured-not-run. The repository’s generic `package.json` scripts and CI workflow configure unrelated TypeScript/build/test checks; they do not configure a Firecrawl extraction or compaction run. The Firecrawl lane is **absent**, rather than merely present and unexecuted.

### Blocked

Reproduction is blocked by missing required artifacts:

- Firecrawl source or wrapper implementation.
- Pinned Firecrawl/client dependency and version.
- Crawl/extraction URLs or URL manifest.
- 600-node authoritative input matrix and node-level records.
- Compaction schema/AST/tuple contract.
- Benchmark driver and exact invocation.
- Raw baseline and compacted payloads.
- Raw byte counts, token counts, timestamps, logs, and environment/tool versions.
- A complete formula and numeric inputs for the byte-compaction ratio and latency differential.

The accessible archive’s `scripts/verify-v2.sh`, `scripts/step-gate.sh`, and `case_001.json` are unrelated physical-story verification inputs. They do not unblock Firecrawl reproduction and were not reclassified as Firecrawl evidence.

### Simulated

No Firecrawl-specific simulated output, hardcoded pass, fake log, or fallback implementation was found in the inspected checkout or archive. Generic source prose containing the word “compaction” (for example, incidental story text in `src/domain/blueprintData.ts`) is unrelated and is not evidence of Firecrawl behavior. The preserved attachment’s narrative should not be promoted to simulated execution merely because source is absent; its proper classification is claim-only/blocked.

### Unknown

The following remain unknown rather than zero, false, or a fabricated ratio:

- Actual raw payload bytes and compacted payload bytes.
- Actual byte-compaction ratio.
- Whether any Firecrawl request was ever sent externally.
- URL/domain scope and crawl depth.
- The exact extraction model, schema, AST format, and serialization format.
- Whether the claimed latency values came from a real run, a different environment, or prose generation.
- The exact baseline payload and whether the token counts are measured or estimated.
- Any benchmark variance, warm-up policy, hardware identity, network conditions, or retry behavior.

## Defects and discrepancies

1. **No implementation artifact:** no Firecrawl-named source path exists in the baseline tree; no source was found by content searches in application, test, docs, scripts, server, Python, or external archive paths.
2. **No dependency/config contract:** neither `package.json`, `.env.example`, CI, nor the accessible archive declares Firecrawl or an equivalent extraction client.
3. **No input/output provenance:** the attachment names a 600-node matrix and Python serialization but retains neither node records nor serialized payloads.
4. **Incomplete byte metrics:** the attachment’s byte-level section visibly contains blank mathematical symbols and missing numeric fields, preventing a defensible byte ratio.
5. **No reproducible command record:** no Firecrawl invocation, exit status, request manifest, response capture, timing log, or environment record is retained.
6. **Summary/source conflation risk:** prior recovery prose correctly preserves the benchmark as claim-only, but the attachment’s “evaluated” language must not be treated as an independently passing benchmark.
7. **Baseline metadata discrepancy in pre-existing recovery package:** `recovery/RECOVERY_MANIFEST.json` records an older baseline `4c2b42dffaf915479208077cc4db29e99831e676`, while this audit verified HEAD `10d08ce92c4245a2f5a4971f3100f8d68086e42f`. This does not create Firecrawl evidence and limits the manifest’s identity as a baseline record for this audit.
8. **Untracked report directory:** Git status shows `recovery/wave3/` untracked. This is pre-existing workspace state and was preserved; the requested report is written within it.

## Exact relevant paths and hashes

| Path | Role | Size | SHA-256 | Classification |
|---|---|---:|---|---|
| `/tmp/BadGirls-independent/recovery/attachments/Pasted_content_03.txt` | Preserved Protocol 600 prose containing Firecrawl and benchmark claims | 13,269 bytes | `8fee0dfdc0dd9397e4d891561ec072f43c15b3d84fd1d58ead0a0ba44116d34f` | External-copied; claim-only for execution |
| `/tmp/BadGirls-independent/recovery/protocol600-taxonomy.json` | Machine-readable recovery summary; zero observed node records | 2,329 bytes | `c0feef57a4cab772efe95e85fc641a264d0e1b22feb936a523f9552c10f7d43a` | Verified-local summary; missing-source register |
| `/tmp/BadGirls-independent/recovery/wave3/01-protocol600-recovery.md` | Prior corroborating audit | 13,283 bytes | `aaff560fabd680f5978e57d9cb9dbc4e3e1e135eb7af56675a202c5eed27f439` | Verified-local report; not raw execution evidence |
| `/tmp/BadGirls-independent/recovery/SECOND_PASS_DISCREPANCY_REPORT.md` | Prior discrepancy report | 8,664 bytes | `37c55684496f686a0852854ea142e2626c59e8474f6f0a98aa60b90489f45258` | Verified-local report; not raw execution evidence |
| `/tmp/BadGirls-independent/package.json` | Runtime/build manifest | 1,342 bytes | Not computed in this audit | Verified-local; no Firecrawl config |
| `/tmp/bad_girls_archive/bad_girls_chat/scripts/verify-v2.sh` | Unrelated physical-story verifier | present | not copied or modified | Not Firecrawl evidence |
| `/tmp/bad_girls_archive/bad_girls_chat/assets/story/case_001.json` | Unrelated story fixture | present | not copied or modified | Not Firecrawl benchmark input |

The `package.json` row intentionally does not assert a file hash because the audit command set did not hash that file; no hash is fabricated.

## Commands executed and exit codes

All commands were executed from `/tmp/BadGirls-independent` and were read-only except the final creation of this requested Markdown report.

| Command / operation | Exit code | Purpose / result |
|---|---:|---|
| `git status --short --branch` | 0 | Verified branch state and preserved untracked `recovery/wave3/`. |
| `git rev-parse HEAD` | 0 | Verified HEAD `10d08ce92c4245a2f5a4971f3100f8d68086e42f`. |
| `find /tmp/BadGirls-independent /tmp -type f ...` candidate filename search | 1 | No Firecrawl/compaction/extraction/benchmark-named files; grep stage had no matches. |
| `git grep -inE 'firecrawl|...|benchmark|...'` | 1 | No matching tracked source content in the initial tracked search. |
| `git log --all --regexp-ignore-case --grep='firecrawl\|...` | 0 | Command completed; no matching commit was printed. |
| `git ls-tree -r --name-only HEAD | grep -iE 'firecrawl|compact|extract|benchmark|crawl|scrap' | wc -l` | 0 pipeline | Count was `0`; `wc` masks grep’s no-match status, so the numeric result is the evidence. |
| Recursive content search over `/tmp/bad_girls_archive`, `lib`, `src`, `tests`, `docs`, `scripts`, `server.ts`, `mercurysi_core.py` | 0 overall loop | Archive/lib/tests/docs/scripts/server/Python had no Firecrawl hits; `src/domain/blueprintData.ts` had one unrelated “compaction” story-text hit. |
| `find /tmp/bad_girls_archive -maxdepth 4 -type f -print | sort` | 0 | Enumerated accessible external archive; no Firecrawl-named artifact. |
| Targeted `grep -inE -C 4` on `recovery/attachments/Pasted_content_03.txt` | 0 | Verified exact claim sections and incomplete byte metrics. |
| Targeted grep on `recovery/protocol600-taxonomy.json` | 0 | Verified zero node records and UNKNOWN compaction/latency formulas. |
| `stat` and `sha256sum` on relevant recovery artifacts | 0 | Verified sizes and hashes listed above. |
| `sha256sum evidence/* recovery/RECOVERY_MANIFEST.json recovery/SOURCE_INVENTORY.json` | 0 | Hashed unrelated retained evidence and recovery metadata; no Firecrawl execution artifact surfaced. |
| Read-only inspection of `package.json`, `.env.example`, CI, recovery manifest, and prior reports | 0 | Verified no Firecrawl dependency/config and identified baseline metadata discrepancy. |

No Firecrawl benchmark, extraction, build, or network command was run: required implementation and inputs are absent, and a speculative rerun would violate the no-fabrication requirement.

## Unblocking requirements

To move this workstream beyond BLOCKED, provide provenance-bound copies of the Firecrawl implementation/client, pinned dependency lockfile, URL manifest, authoritative 600-node input corpus, extraction/compaction schema, exact benchmark driver, raw baseline and compacted payloads, raw logs with exit codes and timing, environment/tool versions, and complete byte/latency formula inputs. Re-run from those bytes in a controlled environment and retain command output plus hashes. Until then, all Firecrawl implementation and benchmark statements remain claim-only, and all compaction ratios remain unknown.

## Verdict

**BLOCKED.** Accessible evidence establishes only that a copied attachment contains Firecrawl/compaction claims and that the current baseline/workspace lacks the source and execution artifacts needed to verify them. No verified-local Firecrawl extraction or compaction run exists, and no ratio is reported or inferred.
