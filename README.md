# StoryCore Studio

[![CI](https://github.com/liquidosnow-dev/BadGirls/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/liquidosnow-dev/BadGirls/actions/workflows/ci.yml)
[![CodeQL](https://github.com/liquidosnow-dev/BadGirls/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/liquidosnow-dev/BadGirls/actions/workflows/codeql.yml)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
![Bun](https://img.shields.io/badge/Bun-1.5%2B-black?logo=bun&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.x-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8.x-646CFF?logo=vite&logoColor=white)

**StoryCore Studio** is a local-first web app for building and testing branching stories. It
is the app in the `BadGirls` repo.

The app runs in your browser. It uses a React 19 front end and an Express server. Story play,
local storage, and signing checks work offline. AI features need a Gemini API key or an
OpenAI-compatible endpoint.

One rule drives the project: **show only what the evidence supports.** A missing or failed check
shows as unknown or failed. It never shows as a pass.

![StoryCore Studio Material Lab running in Chromium](evidence/material-lab-chromium.webp)

## Features

- **Blueprint & FFCA** — browse two bundled cases (`The Midnight Ledger` and `The Harbor
  Vault`), their dialogue graphs, and the package-layer contracts.
- **Story Engine** — play branching dialogue with clue prerequisites. It shows a clue timeline
  and stores progress in browser `localStorage` or in memory. `localStorage` handles schema
  migration and corrupt data.
- **Attestation & SPSC** — RFC 8785 JSON canonicalization, Ed25519 signing with replay checks,
  domain-separated Merkle trees, and L0–L5 stage checks. Each check fails closed.
- **Multimodal Lab** — transcribe audio, analyze images and videos, generate media with Gemini,
  and configure the local LLM FFI harness.
- **Material Lab** — a live WebGL2 Liquid Glass canvas. It has bundled GLSL shaders, six material
  controls, pointer input, and runtime evidence that fails closed.
- **Chatbot** — switch between Gemini models, an OpenAI-compatible endpoint, and a zero-network
  local archive. Enter keys in the BYOK Vault. They stay in `sessionStorage` and go only to
  same-origin `/api/gemini/*` and `/api/mercurysi/*` requests.
- **Skill Registry** — ingest user-authorized Markdown skill files and CSV spreadsheets into a
  SQLite registry. It extracts metadata and procedure steps, keeps immutable SHA-256 artifacts,
  routes issues to a review queue, and supports filtered JSON/CSV exports. Skill content is
  parsed as data only and is never executed or followed.

## Quick start

You need **Bun 1.5 or newer** (`bun.lock` uses lockfile version 2) and **Node.js 22 or newer**
(the test runner uses `tsx`). You need Python 3.12 or newer only for the Python parity tests.

```bash
# 1. Install locked dependencies
bun install --frozen-lockfile

# 2. Start the dev server (Vite middleware + Express API)
bun run dev

# 3. Open http://localhost:3000
```

To use Gemini features without the in-app BYOK Vault, copy the example file and add your key:

```bash
cp .env.example .env
# Edit .env and set GEMINI_API_KEY
```

You can also open the **BYOK Vault** in the top bar and enter keys there. Keys in the vault live in
`sessionStorage` for the current tab only.

## Verification

Install the pinned Python test dependency. Then run all checks:

```bash
python3 -m pip install -r requirements-dev.txt
bun run ci
```

`bun run ci` runs five checks in order: type check, production build, unit tests (60 tests), Python
parity and hardening tests, and the seeded chaos suite (8 scenarios). Run the dependency audit
separately:

```bash
bun run audit
```

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start the Vite + Express development server on port 3000 |
| `bun run build` | Build the production bundle into `dist/` |
| `bun run start` | Serve the production build with `NODE_ENV=production` |
| `bun run lint` | Type check with `tsc --noEmit` |
| `bun run test` | Run unit tests with the Node test runner via `tsx` |
| `bun run test:parity` | Run Python parity and hardening tests |
| `bun run test:chaos` | Run the seeded chaos runner (`--seed=42`, 120 max cases) |
| `bun run audit` | Run `bun audit` against installed packages |
| `bun run ci` | Run lint, build, unit tests, parity, and chaos in one command |

To run one test file:

```bash
bunx tsx --test src/domain/attestation.test.ts
```

## Configuration

Copy `.env.example` to `.env` and set only the values you need. Never commit `.env`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | For server-side Gemini calls | Fallback key when a request has no BYOK Gemini key |
| `PORT` | No | HTTP port for the server (default `3000`) |
| `ATTESTATION_ED25519_SEED_HEX` | No | 64-character hex Ed25519 seed for stable signing keys. Without it, the server creates new keys on each start |
| `ATTESTATION_ADMIN_TOKEN` | In production, to rotate keys | Expected value of the `x-attestation-admin` header for `POST /api/attestation/rotate` |
| `UNCENSORED_API_BASE_URL` | For the `uncensored_api` chat backend | HTTPS base URL of an OpenAI-compatible endpoint |
| `UNCENSORED_API_KEY` | No | Server-side fallback key for that endpoint; a BYOK key takes priority |
| `SKILL_REGISTRY_DB_PATH` | No | SQLite path for the Skill Registry (default `data/skill-registry.db`; use `:memory:` for ephemeral storage) |

## Architecture

```text
src/
  components/        React workspace views (sidebar, story engine, attestation, labs, skills, chatbot)
  domain/            Pure TypeScript logic and unit tests (attestation, story engine, bridges, catalog, skill registry)
  design-system/     LiquidOS Liquid Glass renderer, GLSL shaders, runtime evidence model
  lib/               BYOK vault and same-origin fetch interceptor
  server/            Skill Registry SQLite store and Express routes
  styles/            Opt-in Liquid Glass CSS tokens and fallbacks
server.ts            Express API, rate limits, concurrency guard, BYOK header checks
mercurysi_core.py    Python reference for JCS, Merkle, Ed25519, and SQLite WAL storage
lib/, test/          Dart/Flutter reference sources and parity test (not a buildable Flutter package)
tests/               Python parity/hardening tests and shared golden vectors
scripts/             Seeded chaos runner
docs/                Architecture and engineering baseline documents
evidence/            Runtime evidence and acceptance report
recovery/            Provenance records, discrepancy audit, release acceptance matrix
release/             Wave release notes
```

### API routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Health, active brain, attestation key ID, and public key |
| `POST` | `/api/attestation/sign` | Sign a payload hash with nonce and timestamp replay checks |
| `POST` | `/api/attestation/rotate` | Rotate the server signing key (requires admin token in production) |
| `POST` | `/api/mercurysi/teardown` | Generate a structured REA teardown card |
| `POST` | `/api/gemini/chat` | Chat on the `frontier`, `uncensored_api`, or `local_archive` backend |
| `POST` | `/api/gemini/reason-audit` | Deep (Carbon) or fast architecture and story-graph audit |
| `POST` | `/api/gemini/transcribe` | Transcribe audio |
| `POST` | `/api/gemini/analyze-image` | Analyze an image |
| `POST` | `/api/gemini/analyze-video` | Analyze a video |
| `POST` | `/api/gemini/generate-image` | Generate an image with an allowed aspect ratio |
| `POST` | `/api/gemini/generate-video` | Generate a video through the Interactions API |
| `POST` | `/api/gemini/genui-card` | Generate a validated GenUI case summary card |
| `GET` | `/api/skills` | Query Skill Registry records with name, trigger, tag, source, version, and status filters |
| `POST` | `/api/skills/ingest` | Ingest user-authorized Markdown skill files or CSV spreadsheets |
| `GET` | `/api/skills/export` | Export registry records as JSON or CSV, projected to requested fields |
| `GET` | `/api/skills/sources` | List registered Skill Registry sources |
| `PATCH` | `/api/skills/sources/:sourceId` | Enable or disable ingestion for a source |
| `GET` | `/api/skills/review` | List open, resolved, or all review queue entries |
| `GET` | `/api/skills/:skillId` | Return one Skill Registry record |
| `GET` | `/api/skills/:skillId/artifacts` | Return immutable artifact history for a skill |

### Safety and security boundaries

- BYOK keys stay in tab `sessionStorage`. The fetch interceptor sends them only to same-origin
  `/api/gemini/*` and `/api/mercurysi/*` requests.
- The server rejects malformed BYOK headers with `401`. It removes those headers from
  `req.headers` and scrubs known key patterns from error messages.
- JSON body parsing runs only on API routes. Limits are 16 KB for attestation, 35 MB for
  `/api/gemini/*`, and 1 MB for teardown.
- `/api/attestation/*` allows 120 requests per minute per IP. `/api/gemini/*` and
  `/api/mercurysi/*` allow 40 per minute per IP and share a 24-request in-flight limit.
- MIME types, aspect ratios, models, GenUI widgets, and URI schemes use allowlists on the
  server and in the domain layer.
- Skill Registry ingestion is parse-only. It never executes skill text, follows links, or fetches
  repositories. The MVP accepts user-provided files and CSV rows, stores source snapshots, and
  rejects `repository_connector` sources. See [docs/SKILL_REGISTRY_MVP.md](docs/SKILL_REGISTRY_MVP.md).

Read [SECURITY.md](SECURITY.md) for the reporting process. This summary is not a security
certification. See [SKILL.md](SKILL.md) and the evidence records for the tested scope.

## Evidence and current limits

The repository records claims, tests, and acceptance evidence side by side. Keep these limits in
mind:

- The current accepted runtime path is the Material Lab in local desktop Chromium.
- Dart sources under `lib/` and `test/` are reference material. There is no root `pubspec.yaml`, so
  Flutter analysis and tests do not run. CI reports this as NOT RUN.
- Several lanes remain open: Protocol 600 corpus recovery, cross-browser and mobile GPU checks,
  public-key registry anchoring, and production release approval. The recorded verdict in
  [recovery/README.md](recovery/README.md) is `partial-evidence-backed-recovery-not-complete`.
- Do not turn a NOT RUN, blocked, or unknown result into a pass. Update the evidence records with
  real command output when a lane changes.

## Documentation

| Document | Contents |
| --- | --- |
| [SKILL.md](SKILL.md) | Operational contract, security boundaries, and regression test matrix |
| [docs/SKILL_REGISTRY_MVP.md](docs/SKILL_REGISTRY_MVP.md) | Skill Registry MVP decisions, data model, API, export rules, and limits |
| [docs/design/LiquidOS_LIQUID_GLASS_SHADER_ARCHITECTURE.md](docs/design/LiquidOS_LIQUID_GLASS_SHADER_ARCHITECTURE.md) | Liquid Glass material model, evidence-to-UI rules, validation plan |
| [docs/engineering/ENTERPRISE_HARDENING_BASELINE.md](docs/engineering/ENTERPRISE_HARDENING_BASELINE.md) | Hardening baseline, CI correction, release gates |
| [evidence/ACCEPTANCE_REPORT.md](evidence/ACCEPTANCE_REPORT.md) | Local Chromium runtime acceptance report |
| [recovery/README.md](recovery/README.md) | Recovery package, inventories, and discrepancy audit |
| [release/LIQUIDOS_BADGIRLS_WAVE2.md](release/LIQUIDOS_BADGIRLS_WAVE2.md) | Material Laboratory Wave 2 release notes |
| [CHANGELOG.md](CHANGELOG.md) | Notable changes and repository maintenance history |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Setup, checks, code rules, and pull request process |
| [SUPPORT.md](SUPPORT.md) | Where to ask for help |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Community standards and enforcement |
| [SECURITY.md](SECURITY.md) | Private vulnerability reporting |

## Repository skills

The repository includes agent skills in [`.agents/skills/`](.agents/skills) and pins them in
[`skills-lock.json`](skills-lock.json). `.claude/skills/` links to the same folders.

- **[github-repo](.agents/skills/github-repo/SKILL.md)** — audits and improves repository quality:
  README, community files, templates, metadata, CI, and release hygiene.
- **[metadata-check](.agents/skills/metadata-check/SKILL.md)** — reviews short metadata strings such
  as repo descriptions and taglines.
- **[readability-check](.agents/skills/readability-check/SKILL.md)** — reviews multi-paragraph prose
  for clear, simple English.

Restore the locked skills with the skills CLI:

```bash
npx skills@latest install
```

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. In short: run the checks,
keep evidence claims truthful, and use Conventional Commits (`type(scope): summary`).

For security issues, follow [SECURITY.md](SECURITY.md). Do not open a public issue for a
vulnerability.

## License

This repository is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for
attribution. The archive `recovery/attachments/liquid_os_dart_flutter_codebase.txt` includes
files marked Apache-2.0.
