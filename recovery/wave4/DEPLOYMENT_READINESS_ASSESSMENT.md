# LiquidOS / BadGirls Deployment-Readiness Assessment

**Assessment date:** 2026-12-02 UTC
**Repository:** `/tmp/BadGirls-wave3-repair`
**Branch:** `wave3/evidence-provenance-repair`
**Baseline/head:** `fcb33ea370fff09723c3666e04067f623cff958b` (`fcb33ea`)
**Remote alignment:** `HEAD...origin/wave3/evidence-provenance-repair = 0 0`
**External deployment:** none performed

## Executive verdict

**Enterprise/production release: BLOCKED / NOT READY.**

The repository is a defensible **web local-review candidate** and the newly recovered Rust capability kernel is a **local-verified candidate**, but neither is a production release. The passing checks establish only the scopes stated below. They do not establish Flutter/mobile execution, native ABI compatibility, physical-device behavior, cross-browser GPU acceptance, Protocol 600 completeness, cryptographic custody, durable production trust, supply-chain approval, or independent security review.

A separate packaging defect was found and repaired during this review: the original production script ran `node server.ts`, which failed before startup because Node could not resolve the TypeScript extensionless imports. The build now emits an ignored `server.js` bundle and `start` runs that bundle. This fix is locally verified but remains **uncommitted**.

## Verification record

| Claim | Result | Evidence and boundary |
|---|---|---|
| TypeScript lint/type check | PASS | `bun run ci` -> `tsc --noEmit` |
| Vite client build | PASS | `bun run ci` -> Vite production build; warning remains for `__dirname` with `configLoader: 'native'` |
| Server production bundle | PASS | `bun run build:server`; `server.js` generated from `server.ts` with esbuild |
| TypeScript tests | PASS | 33 passed, 0 failed |
| Python parity/hardening | PASS | `ALL PARITY & CRYPTO CHECKS PASSED`; `PYTHON HARDENING & WAL CHAOS TESTS PASSED` |
| Seeded chaos | PASS | 8/8 scenarios passed fail-closed with seed 42 |
| Production HTTP smoke | PASS, local only | `NODE_ENV=production PORT=4173 bun run start`; `/api/health` HTTP 200 and `/` HTTP 200 |
| Rust formatting/tests/lint | PASS, local only | `cargo fmt --check`, `cargo test --locked` (12 passed), clippy with `-D warnings` |
| Rust diagnostic executable | PASS, local only | Release run reached `Ready` and `Stopped` with 262144-byte arena |
| WebGL runtime | PASS within prior evidence boundary | Chromium-only evidence; cross-browser/device/physical-GPU lanes absent |
| Flutter/mobile/native operation | BLOCKED | No authoritative lockfile/toolchain/platform trees/native ABI/model artifacts/device runs |
| Protocol 600 structural compiler gate | PASS, local only | Bootstrapper materialized 600 schema-conforming nodes and 1,139 DAG edges; Python/Rust Merkle parity and tamper rejection passed |
| Protocol 600 enterprise lane | PARTIAL / BLOCKED | Generated corpus is not proven authoritative semantic source; benchmark inputs/logs, physical release set, registry anchor, and independent review remain absent |
| Cryptographic production trust | PARTIAL / BLOCKED | Local primitive tests exist; independent trust anchor, custody proof, durable ledger, and release signature absent |
| Supply-chain / enterprise security | INCOMPLETE | Full SBOM, license/vulnerability review, and independent red-team evidence absent |

The production smoke response reported `byokActive: false` and `hasApiKey: false`; this confirms the configured no-key health behavior, not AI-provider availability or production inference readiness. The smoke environment supplied an attestation key and therefore does not validate the missing-key production fallback.

### Newly attached Flutter evidence — **SUMMARY-ONLY / NOT INTEGRATED**

The attached `Pasted_content_10.txt` reports a Flutter 3.50.1 / Dart 3.14.0 environment and claims that three feature-first packages were analyzer-clean with 17 domain, 20 data, and 11 presentation tests passing. It also reports real in-memory SQLite/Drift tests and explicitly states that no Android/iOS app shell, device build, model runtime, llama.cpp/LiteRT-LM FFI, GBNF, or GPU path was built.

This improves the historical evidence record but does **not** change the Flutter/mobile/native verdict. The attachment contains narrative claims and reproduction paths, not the referenced `mobile/features/dialogue` source tree, raw command logs, lockfile, platform trees, device artifacts, or durable toolchain capture. A checkout inspection found `mobile/features/dialogue` absent; the current repository contains only the previously recovered external Flutter artifact under `recovery/external/flutter-native/bad_girls_chat/`. The attachment is therefore classified as **summary-only / claim-backed**, not as integrated or independently reproducible mobile source evidence.

### Newly attached Protocol 600 bootstrapper — **LOCAL STRUCTURAL PASS / ENTERPRISE BLOCKED**

The attached `Pasted_content_11.txt` was reconstructed into `protocol600_deploy_align.py` after repairing paste-collapsed Python separators/imports/constants and two malformed Rust-template escape sequences. In a disposable workspace, and again in this repository, it materialized 600 nodes (`P600-N000` through `P600-N599`), 1,139 causal DAG edges, schema and corpus manifests, standalone Python and Rust verifiers, a Cargo release guard, `VERIFICATION_RECORD.md`, and `HANDOFF_MANIFEST_V1.json`. The Python verifier, Rust verifier, S4→S5 FSM seal, Cargo release build, cross-runtime Merkle root parity, and isolated `P600-N342.json` tamper rejection all passed.

This closes the previous **absence of a runnable structural compiler gate** but does **not** prove that the generated corpus is the historically authoritative Protocol 600 corpus or that its invariant text represents complete runtime semantics. The enterprise Protocol 600 lane therefore remains **PARTIAL / BLOCKED** pending source provenance, semantic review, benchmark inputs and raw logs, registry anchoring, physical release evidence, and independent verification.

## Release-lane verdicts

### 1. Web local-review candidate — **PASS WITH BOUNDARY**

The web lane is suitable for controlled local review. Fresh repository CI passed after the server packaging repair, and the compiled server served both the health endpoint and the built index successfully. Existing WebGL evidence remains limited to Chromium and the previously documented runtime scope. This is not a public production acceptance.

Required before production promotion: hosted evidence for the exact release commit, cross-browser/device and physical-GPU evidence, context-loss/resource-reconstruction evidence where supported, security/supply-chain review, durable trust configuration, rollback procedure, and an authorized release artifact/signature.

### 2. Rust kernel local-verified candidate — **PASS WITH BOUNDARY**

`liquidos-kernel/` has source, a generated `Cargo.lock`, deterministic codec/handshake/arena/ring/notification implementation, tests, and a native diagnostic executable. Local Rust verification passed and the crate is included in the evidence release-candidate history. Local execution still does not establish a production OS integration, ABI contract, hardware target matrix, IPC deployment, audit, or independent cryptographic review.

The implementation should be classified as **reconstructed/current-worktree and locally verified**, not as recovered production substrate.

### 3. Flutter/mobile/native lane — **BLOCKED**

The available Dart/Flutter material is partial source recovery and documentation, not an operational mobile release. The following remain absent or unverified: authoritative dependency lockfile, exact Flutter/Dart toolchain, Android/iOS platform trees, Gradle/Pod/native build outputs, ABI/library artifacts, model bytes/manifests, Dart execution, and physical-device logs. Structural presence and Python checks do not substitute for Flutter compilation, FFI execution, or device acceptance.

### 4. Protocol 600 lane — **PARTIAL / BLOCKED**

The repository now contains a locally generated and cross-runtime-verified 600-node structural corpus plus a fail-closed tamper audit. That is evidence for the compiler/verifier implementation, not proof of authoritative semantic recovery. The authoritative source provenance, benchmark drivers and inputs, raw logs, Firecrawl/source inputs, registry anchor, physical release set, and independent semantic review remain missing. No release banner or count may be accepted as production evidence without those inputs.

### 5. Enterprise/production release — **BLOCKED**

Production acceptance is blocked by the combined unresolved gates above. Passing local CI and a local HTTP smoke test cannot override missing source, device, trust, protocol, supply-chain, hosted, and independent-review evidence.

## Production configuration risks

1. **Attestation key custody:** `server.ts` uses an ephemeral Ed25519 signing key when `ATTESTATION_ED25519_SEED_HEX` is absent in production and logs a warning. A production deployment must fail closed or be explicitly prevented from starting without an approved durable key-management and trust-anchor path. The current local smoke run did not exercise the missing-key branch.
2. **Trust anchor and release signature:** local Ed25519/JCS/Merkle tests do not establish independent key custody, public registry anchoring, append-only ledger durability, or a signed release manifest.
3. **Server packaging:** repaired locally by adding `build:server`, making `build` emit `server.js`, and changing `start` to run `node server.js`. The generated bundle is ignored and must be recreated by the deployment build.
4. **Vite warning:** `vite.config.ts` uses `__dirname` under `configLoader: 'native'`. It did not fail the build, but should be migrated to the supported `import.meta.dirname` approach or otherwise verified against the target Vite version before release.
5. **AI availability:** the health response showed no configured provider key in the smoke environment. AI routes require configured provider credentials or an approved BYOK path; health success must not be interpreted as inference readiness.

## Exact packaging state

The branch is synchronized with its remote and has no ahead/behind divergence. It has **two modified tracked files** and **15 untracked source/recovery paths**:

- Modified: `.gitignore`, `package.json`.
- Untracked Rust crate: 9 paths under `liquidos-kernel/` (`Cargo.toml`, `Cargo.lock`, `README.md`, and 6 Rust source files).
- Untracked Wave 4 artifacts: 6 Markdown files under `recovery/wave4/`, including the Rust verification, architecture, IPC, security-monitor, roadmap, and YouTube analysis documents.

Generated `dist/`, `server.js`, Rust `target/`, and Python `__pycache__/` outputs are excluded by ignore rules. The ignore additions are intentionally scoped to generated artifacts; they do not stage or commit any code.

**Required packaging decision before release:** intentionally stage or explicitly exclude the Rust crate and each Wave 4 recovery artifact. Do not treat their presence in the worktree as release inclusion. No commit, push, merge, publish, or deployment was performed during this assessment.

## Completeness and recovery audit boundary

This assessment uses the accessible current checkout, the inherited review context, attached audit material, and the existing recovery documents. It does not prove complete recovery of any external DeepSeek or otherwise inaccessible project history. The recovery verdict is therefore:

> **partial-evidence-backed recovery; not complete recovery**

### Ten-category discrepancy summary

1. **Source omitted:** authoritative Flutter/native project, Protocol 600 corpus, benchmark inputs/logs, physical release set, and independent trust artifacts are absent.
2. **Discussed modules absent:** operational mobile/native runtime, production capability monitor integration, full protocol registry/benchmark lane, and physical deployment adapters are not represented as runnable modules.
3. **Dependencies unmapped:** Flutter/Dart lockfile, exact SDK, native libraries/ABIs, model artifacts, and production key/registry dependencies are not pinned or evidenced.
4. **Interfaces without contracts:** native FFI/ABI ownership and version contract, device packaging contract, Protocol 600 node/schema contract, and durable key-custody/ledger contract remain incomplete.
5. **Summary-only files:** portions of the historical vision, YouTube-derived architecture, and prior audit claims are represented by reports rather than source bytes or independently repeatable artifacts.
6. **Historical decisions omitted:** inaccessible external history and any unexported task/DeepSeek records cannot be compared; source identity and decision chronology are therefore incomplete.
7. **Contradictions:** release banners or implementation claims that imply operational Protocol 600/mobile/cryptographic readiness conflict with the current evidence matrix and must remain blocked.
8. **Missing tests/configurations:** Flutter analyzer/build/device jobs, native ABI tests, cross-browser/physical-GPU lanes, full SBOM/license scan, independent red-team run, and Protocol 600 benchmark harness are absent or unrun.
9. **Reconstructed files:** the Rust kernel and several Wave 4 design/analysis documents are newly created/reconstructed worktree artifacts, not byte-for-byte historical recovery.
10. **Unsupported claims:** production readiness, operational native/mobile support, complete 600-node recovery, durable cryptographic trust, and enterprise acceptance lack the required retained source and execution evidence.

## Next release gates

1. Decide which untracked Rust and recovery artifacts are authorized for inclusion; stage only after review.
2. Commit the production bundling repair and rerun hosted CI against that exact commit; local CI is not hosted acceptance.
3. Make production attestation fail closed without an approved durable key/trust-anchor mechanism.
4. Recover and verify the Flutter/native source, lockfile, platform trees, ABI/model artifacts, and device evidence.
5. Recover the authoritative Protocol 600 corpus and benchmark/release evidence.
6. Complete cross-browser/device/GPU resilience, supply-chain/SBOM/license, independent security, rollback, and signed-release checks.
7. Reissue the acceptance matrix only from observed evidence. Until then, retain the production verdict as **BLOCKED**.
