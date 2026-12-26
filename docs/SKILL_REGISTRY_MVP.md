# Skill Intelligence Database — MVP

The Skill Registry ingests user-authorized skill files and CSV spreadsheets, extracts metadata
and procedural content, stores immutable content revisions, and supports filtered JSON/CSV
exports.

Skill content is untrusted data. The registry parses and stores it as text. It never executes
embedded instructions, never evaluates content, and never follows links found in a skill or
spreadsheet.

## Decisions

| Decision | MVP choice |
| --- | --- |
| Runtime and language | TypeScript in the existing Express app. Runs on Node.js 22+ (tests, `tsx`) and Bun 1.5+ (`bun run start`). |
| Database and hosting | SQLite on the same host as the server, with foreign keys, WAL mode, and a 5-second busy timeout. Default path: `data/skill-registry.db`. Override with `SKILL_REGISTRY_DB_PATH`. Use `:memory:` for ephemeral stores. |
| Database driver | Built-in `node:sqlite` under Node.js and `bun:sqlite` under Bun. No native dependency is added. |
| Repository types and auth | No network repository connector in the MVP. Only user-selected files and CSV rows are accepted. `repository_connector` is rejected; private or authenticated repositories need a future approved read-only connector. |
| Spreadsheet format | UTF-8 CSV (RFC 4180 quoting). Maximum 500 data rows per file. |
| Column mapping | Required: `name`, `body`. Optional: `description`, `version`, `triggers`, `capability_tags`, `required_tools`, `procedure_steps`, `source_path`, `source_revision`. Unknown columns are kept in artifact `frontmatter`. |
| List encoding in CSV | JSON array, or values separated by `\|` or new lines. Semicolons also split `triggers`; commas also split `capability_tags` and `required_tools`. `procedure_steps` accepts JSON, a numbered/bulleted list, or `\|`-separated steps. |
| Search | SQL filters only in the MVP: case-insensitive `LIKE` for partial text, `json_each` for trigger phrases and capability tags, and B-tree indexes on registry lookup columns. No full-text or vector index yet. |
| Retention and audit | Artifacts are immutable and identified by UUID. A source snapshot table keeps the original file text (or original spreadsheet row JSON) separately from the normalized body. There is no delete endpoint. |
| Access control | The current app has no user login. Deploy it behind the existing trusted host or network boundary. Registry routes are same-origin like the rest of the API and share the 120 requests/minute limiter. |

## Data model

The three required tables match the build spec:

- `skill_sources`: registered source, type, locator, read-only access mode, enabled flag.
- `skills_registry`: one row per skill in a source, with metadata, capability tags, current
  artifact pointer, and lifecycle status (`active`, `archived`, `needs_review`).
- `skill_artifacts`: immutable per-skill artifact history. `UNIQUE(skill_id, content_sha256)`
  prevents duplicate bodies for the same skill.

Two supporting tables make the review and audit rules runnable:

- `skill_source_snapshots`: original source content and its raw SHA-256, keyed by artifact.
- `skill_review_queue`: open/resolved entries for ambiguous names, missing provenance, parse
  failures, and incomplete records. Entries keep `skill_id` nullable so a spreadsheet that cannot
  be parsed at all is still retained as a review item.

### Skill identity and revisions

- A skill is identified by source plus case-insensitive, whitespace-trimmed name.
- Re-importing a skill with a name that already exists more than once in the same source, or
  importing the same name with different paths in one request, marks the records as ambiguous
  and routes them to review.
- The body digest is SHA-256 over the normalized instruction body: BOM removed, CRLF/CR changed
  to LF, trailing spaces/tabs removed per line, 3+ blank lines collapsed to 2, and the body
  trimmed. Frontmatter is not part of the digest.
- If the digest equals the current artifact, ingestion returns `duplicate_skipped` and writes no
  new artifact.
- If the digest is new for the skill, ingestion appends an immutable artifact and updates
  `current_artifact_id`.
- If the digest matches an older, non-current artifact (a revert), ingestion reuses that artifact
  and points `current_artifact_id` back to it. The `(skill_id, content_sha256)` unique constraint
  is preserved.

### Validation

- `valid`: frontmatter parsed, name and body are non-empty, and no soft field issues were found.
- `partial`: record is retained, but there is a parse or field issue. Examples: malformed YAML
  with a usable Markdown heading and body, missing frontmatter, wrong field type, ambiguous name,
  or missing spreadsheet `source_path`.
- `invalid`: name and/or body are missing or unreadable. The record and raw source snapshot are
  still stored, and it goes to review.

Malformed YAML frontmatter is stored as `frontmatter.__parse_error` plus
`frontmatter.__raw_frontmatter`. Every issue adds a specific note to `validation_notes`.

### Extracted content

- `required_tools`: explicit frontmatter/column values plus list items under a `Tools` /
  `Required Tools` heading and `Tools:` / `Required tools:` lines.
- `procedure_steps`: ordered objects `{ order, text, section }`. The parser uses list items in
  `Procedure`, `Steps`, `Workflow`, `Instructions`, `Process`, `Runbook`, or `How to` sections.
  If none exist, it uses numbered lists or `Step N:` lines. CSV `procedure_steps` cells override
  body extraction.
- `capability_tags`: lower-case kebab-case labels from `capability_tags`, `capabilities`, or
  `tags` frontmatter, or the CSV column.

## API

All routes are same-origin under `/api/skills`. JSON request bodies are limited to 6 MB. Ingestion
accepts at most 200 items, 512 KB per item, and 5 MB total content.

| Method | Route | Behavior |
| --- | --- | --- |
| `GET` | `/api/skills` | Query records. Returns `{ total, limit, offset, records }`. |
| `POST` | `/api/skills/ingest` | Ingest user-provided items into a new or existing source. |
| `GET` | `/api/skills/export` | Projected JSON or CSV export. |
| `GET` | `/api/skills/:skillId` | One record. |
| `GET` | `/api/skills/:skillId/artifacts` | Immutable artifact history. Add `include_original=1` for source snapshots. |
| `GET` | `/api/skills/sources` | List registered sources. |
| `PATCH` | `/api/skills/sources/:sourceId` | Set `{ "enabled": true \| false }`. Disabled sources reject ingestion with 403. |
| `GET` | `/api/skills/review` | Review queue. `status=open` (default), `resolved`, or `all`. |

### Query parameters

- `name`: partial, case-insensitive skill name.
- `nameExact`: exact, case-insensitive, trimmed skill name.
- `trigger`: partial, case-insensitive match against any trigger phrase.
- `capabilityTag`: normalized exact capability tag (for example `Release Notes` becomes
  `release-notes`).
- `sourceId`: exact source UUID.
- `source`: partial source display name, or exact source UUID.
- `sourcePath`: partial, case-insensitive source path.
- `version`: exact version string.
- `validationStatus`: `valid`, `partial`, or `invalid`. Filters the current artifact.
- `status`: `active`, `archived`, or `needs_review`.
- `limit` (1–200, default 50) and `offset` (default 0). Export ignores paging and returns all
  matching records.

Every record includes:

```json
{
  "skill_id": "uuid",
  "name": "Release Notes Writer",
  "description": "Drafts release notes from merged changes.",
  "version": "1.0.0",
  "triggers": ["write release notes"],
  "capability_tags": ["release-notes"],
  "source": {
    "source_id": "uuid",
    "source_type": "local_file",
    "display_name": "Team skills",
    "locator": "user-upload://team",
    "access_mode": "read-only (user-provided copy)",
    "source_path": "skills/release/SKILL.md",
    "source_revision": "commit-abc123"
  },
  "current_artifact_id": "uuid",
  "content_sha256": "64 hex characters",
  "validation_status": "valid",
  "validation_notes": [],
  "required_tools": ["github"],
  "procedure_steps": [{ "order": 1, "text": "Read merged pull requests.", "section": "Procedure" }],
  "status": "active",
  "created_at": "ISO timestamp",
  "updated_at": "ISO timestamp"
}
```

### Ingest request

```json
{
  "source": {
    "sourceType": "local_file",
    "displayName": "Team skills",
    "locator": "user-upload://team"
  },
  "items": [
    {
      "path": "skills/release/SKILL.md",
      "content": "---\nname: Release Notes Writer\n---\n# Release Notes Writer\n...",
      "revision": "commit-abc123"
    }
  ]
}
```

To add more items to an existing source, send `"source": { "sourceId": "<uuid>" }`. For a
spreadsheet source, `items` are CSV files; each data row becomes a skill, and the item `path` is
the spreadsheet file path.

### Export

`GET /api/skills/export?format=csv&fields=name,source,content_sha256&trigger=release`

- `format`: `json` (default) or `csv`.
- `fields`: comma-separated allowlist of: `skill_id`, `name`, `description`, `version`,
  `triggers`, `capability_tags`, `source`, `current_artifact_id`, `content_sha256`, `status`,
  `validation_status`, `validation_notes`, `required_tools`, `procedure_steps`, `created_at`,
  `updated_at`.
- With no `fields`, the default is all summary fields including full `source` provenance and
  `content_sha256`. With `fields`, records contain exactly those keys in the requested order.
  Include `source` and `content_sha256` when the export must carry provenance and digest.
- Arrays and objects are JSON-encoded in CSV cells. Text cells that start with a spreadsheet
  formula trigger (`=`, `+`, `-`, `@`, tab, or carriage return) are prefixed with `'`.

## Security boundaries

- No `eval`, `new Function`, dynamic import, shell call, or outbound request uses skill content.
- No repository fetching in the MVP. A `repository_connector` source is rejected with 400.
- The UI renders record fields as React text. It never inserts skill content as HTML or as a
  clickable link.
- Paths and locators are stored as provenance strings. The server never reads or writes a file at
  a submitted path.
- YAML parsing is a safe data-only subset: mappings, nested mappings/lists, inline lists/objects,
  quoted strings, block scalars, comments, booleans, null, and numbers. Anchors, aliases, custom
  tags, and code execution are not supported. Prototype-polluting keys are rejected.
- File paths, source names, locators, and revisions reject ASCII control characters. CSV column
  names that collide with prototypes fail as a parse error and go to review.
- Content limits protect memory and request handling. Oversized requests fail with 400/413.

## Configuration

```bash
export SKILL_REGISTRY_DB_PATH="./data/skill-registry.db"
bun run dev
```

Open the **Skills** tab (or `/?tab=skill-registry`) to import files, search records, inspect the
review queue, and download CSV/JSON exports.

## Verification

```bash
bunx tsx --test src/domain/skillRegistry.test.ts \
  src/tests/skillRegistryStore.test.ts \
  src/tests/skillRegistryApi.test.ts
```

The tests cover the MVP acceptance checks: one record and artifact per valid file, duplicate
suppression across line-ending/trailing-space changes, new digest on changed body, malformed
frontmatter retention, query filters, source and digest on every returned record, spreadsheet
columns, review queue retention, and no network use during ingestion.

## Known limits

- No authentication or per-user access control; use the host or network boundary.
- No archive/delete API or scheduled retention policy yet. `archived` is a valid registry status
  and can be set by future review tooling.
- SQL filters only; no FTS5/vector search.
- No repository connector or automatic spreadsheet column inference beyond the documented aliases.
- No xlsx/xls parsing; convert spreadsheets to UTF-8 CSV first.
