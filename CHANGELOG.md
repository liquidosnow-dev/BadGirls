# Changelog

All notable changes to this project are recorded in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Installed the `github-repo` repository optimization skill and its helper skills
  (`metadata-check`, `readability-check`) in `.agents/skills/`, pinned by `skills-lock.json`.
- Added `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `SUPPORT.md`, `CODE_OF_CONDUCT.md`,
  `CHANGELOG.md`, and `AGENTS.md`.
- Added the Apache License 2.0 (`LICENSE`), a `NOTICE` file, and a license badge.
- Added YAML issue forms (bug report, feature request, and question), a pull request template, and CODEOWNERS.
- Added Dependabot configuration for Bun, pip, and GitHub Actions.
- Added a CodeQL analysis workflow for JavaScript/TypeScript and Python.
- Added `requirements-dev.txt` to pin the Python verification dependency (`cryptography`).
- Added `.gitattributes` and ignore rules for Python caches and local build caches.
- Added `PORT`, `ATTESTATION_ADMIN_TOKEN`, and `UNCENSORED_API_KEY` to `.env.example`.

### Changed

- Fixed the production `start` script to run `server.ts` with Bun instead of bare Node.
- Replaced the invalid job-level `hashFiles()` condition in the CI workflow with a step-level check,
  so workflow runs start and all jobs execute.
- Scoped JSON body parsing to API routes with per-route size limits (16 KB attestation, 35 MB
  Gemini, 1 MB teardown) and moved BYOK header validation ahead of body parsing.
- Moved build-only packages to `devDependencies`.
- Renamed the package from `react-example` to `storycore-studio`, set version `0.1.0`, and pinned
  `packageManager` to `bun@1.5.0`.
- Updated the workflow to pin GitHub Actions by commit SHA, set job timeouts, and use one
  verification step for the repository CI contract.

### Removed

- Removed the unused `motion` and `autoprefixer` dependencies.

## Historical records

Earlier release notes live in [release/LIQUIDOS_BADGIRLS_WAVE2.md](release/LIQUIDOS_BADGIRLS_WAVE2.md)
and [evidence/ACCEPTANCE_REPORT.md](evidence/ACCEPTANCE_REPORT.md).
