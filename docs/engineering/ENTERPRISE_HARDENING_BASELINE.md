# Bad Girls — Enterprise Hardening Baseline

**Status:** ACTIVE / BASELINE ONLY  
**Authority:** Founder direction recorded in ChatGPT on 2026-11-30  
**Target repository:** `liquidosnow-dev/BadGirls`  
**Target branch:** `main`  
**Scope:** GitHub implementation plus separately supplied Flutter archive  
**Acceptance rule:** No claim of release readiness without independently inspectable execution evidence.

## 1. Baseline provenance

The GitHub repository was inspected on 2026-11-30. The observed default branch is `main`. The latest inspected commit before this baseline change was:

- `5b46084a26e709e772e89d1597ff03f0432bf846`
- Subject: `feat(llm): implement pluggable FFI harness architecture`
- Commit date: 2026-11-29T13:24:32Z

The archive previously described as a 29-file Flutter project is a distinct artifact. Its reported 17-check Python verifier result and Merkle root are supplied report data, not independently re-executed evidence in this repository session. The archive itself is not currently available as a source tree in this repository. No archive-to-commit lineage is asserted.

## 2. Confirmed repository facts

- The repository default branch is `main`.
- Root `bun.lock` exists.
- Root `package-lock.json` does not exist.
- Root `pubspec.yaml` does not exist.
- `.github/workflows/ci.yml` previously configured `setup-node` with npm caching and ran `npm ci`, despite the Bun lockfile.
- The previous Flutter workflow fallback ran `dart analyze lib/ test/` without a Flutter package manifest; this cannot establish a valid Flutter package build.
- The repository contains Dart source and a Dart test file, but those facts alone do not establish a buildable Flutter application.

## 3. CI correction

The workflow now:
- Uses Bun and the committed Bun lockfile with frozen installation.
- Runs the existing lint, build, unit, parity/Python-hardening, and chaos scripts.
- Runs Flutter dependency resolution, analysis, and parity tests only when a root `pubspec.yaml` exists.
- Emits an explicit GitHub Actions summary and warning when Flutter validation is not run because the package manifest is absent.
- Grants only read access to repository contents for CI.
- Cancels superseded runs for the same ref.

A green workflow with Flutter marked NOT RUN is not cross-runtime release acceptance. It is an honest partial CI result.

## 4. Separate Flutter archive — required provenance intake

Before modifying or merging the archive implementation, obtain the original archive bytes and record:
1. Original filename and byte length.
2. SHA-256 of the original archive.
3. Extraction procedure and tool version.
4. Full extracted file inventory and per-file SHA-256 manifest.
5. Original archive verifier source and unmodified execution output.
6. Flutter and Dart SDK versions.
7. Dependency lockfile and generated-code requirements.
8. Git origin, branch, commit, or an explicit designation as an uncommitted independent implementation.

The reported Merkle root `bb6198141fe52dc8618b19e3b3f26c657165072f903a33cbdb258406773c543c` is retained as a reported value only; it is not substituted for the archive SHA-256 or independently reproduced root.

## 5. Release gates

- **G1 Source integrity:** provenance, complete inventories, dependency lock integrity.
- **G2 Build integrity:** reproducible dependency resolution, static analysis, target builds.
- **G3 Behavioral integrity:** unit, integration, parity, graph invariants, persistence and failure-path tests.
- **G4 Security integrity:** cryptographic known-answer vectors, key lifecycle, replay resistance, threat-model coverage, dependency and secret scanning.
- **G5 Release integrity:** SBOM, signed artifacts, build provenance, independent verification, rollback evidence.

Each gate is evaluated independently. Structural scans and self-authored tests are useful evidence but are not independent certification.

## 6. Immediate acceptance criteria

- A new CI run completes after the workflow correction; its logs are inspected.
- Flutter validation remains explicitly NOT RUN until the original archive is supplied and its provenance is captured.
- No cryptographic implementation is labeled interoperable until tested against independently sourced known-answer vectors and a second implementation.
- No offline guarantee is accepted without network-denied runtime tests on supported targets.
- No production/release-ready designation is made from a passing compile or workflow alone.

## 7. Change record

This document records the baseline and acceptance rules. It does not claim that the application has passed the release gates.
