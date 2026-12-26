import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  computeBodySha256,
  normalizeCapabilityTag,
  normalizeSkillNameKey,
  parseSkillFile,
  parseSkillSpreadsheetCsv,
  projectSkillRecord,
  type Frontmatter,
  type ParsedSkill,
  type ProcedureStep,
  type RegistryStatus,
  type ReviewQueueEntry,
  type ReviewReason,
  type SkillArtifactDetail,
  type SkillExportField,
  type SkillRecord,
  type SkillSource,
  type SkillSourceType,
  type ValidationStatus,
} from '../domain/skillRegistry';

export class SkillRegistryError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'SkillRegistryError';
    this.status = status;
  }
}

interface SqliteDatabase {
  exec(sql: string): void;
  all<T>(sql: string, params?: unknown[]): T[];
  get<T>(sql: string, params?: unknown[]): T | undefined;
  run(sql: string, params?: unknown[]): { changes: number };
  close(): void;
}

async function openSqlite(location: string): Promise<SqliteDatabase> {
  const isBun = Boolean((process.versions as Record<string, string | undefined>).bun);
  if (isBun) {
    const specifier = 'bun:sqlite';
    const mod = (await import(specifier)) as {
      Database: new (filename: string) => {
        exec(sql: string): void;
        query(sql: string): {
          all(...params: unknown[]): unknown[];
          get(...params: unknown[]): unknown;
          run(...params: unknown[]): { changes?: number | bigint };
        };
        close(): void;
      };
    };
    const db = new mod.Database(location);
    return {
      exec: (sql) => db.exec(sql),
      all: <T>(sql: string, params: unknown[] = []) => db.query(sql).all(...params) as T[],
      get: <T>(sql: string, params: unknown[] = []) =>
        (db.query(sql).get(...params) as T | null) ?? undefined,
      run: (sql: string, params: unknown[] = []) => {
        const result = db.query(sql).run(...params);
        return { changes: Number(result.changes ?? 0) };
      },
      close: () => db.close(),
    };
  }

  const specifier = 'node:sqlite';
  const mod = (await import(specifier)) as {
    DatabaseSync: new (filename: string) => {
      exec(sql: string): void;
      prepare(sql: string): {
        all(...params: unknown[]): unknown[];
        get(...params: unknown[]): unknown;
        run(...params: unknown[]): { changes?: number | bigint };
      };
      close(): void;
    };
  };
  const db = new mod.DatabaseSync(location);
  return {
    exec: (sql) => db.exec(sql),
    all: <T>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...params) as T[],
    get: <T>(sql: string, params: unknown[] = []) =>
      (db.prepare(sql).get(...params) as T | undefined) ?? undefined,
    run: (sql: string, params: unknown[] = []) => {
      const result = db.prepare(sql).run(...params);
      return { changes: Number(result.changes ?? 0) };
    },
    close: () => db.close(),
  };
}

const REGISTRY_SCHEMA = `
CREATE TABLE IF NOT EXISTS skill_sources (
  source_id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN ('local_file', 'spreadsheet', 'repository_connector')),
  display_name TEXT NOT NULL,
  locator TEXT NOT NULL,
  access_mode TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skills_registry (
  skill_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  version TEXT,
  triggers TEXT NOT NULL DEFAULT '[]',
  capability_tags TEXT NOT NULL DEFAULT '[]',
  source_id TEXT NOT NULL REFERENCES skill_sources(source_id),
  source_path TEXT NOT NULL,
  current_artifact_id TEXT REFERENCES skill_artifacts(artifact_id),
  status TEXT NOT NULL CHECK (status IN ('active', 'archived', 'needs_review')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skill_artifacts (
  artifact_id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL REFERENCES skills_registry(skill_id),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64),
  normalized_body TEXT NOT NULL,
  frontmatter TEXT NOT NULL DEFAULT '{}',
  required_tools TEXT NOT NULL DEFAULT '[]',
  procedure_steps TEXT NOT NULL DEFAULT '[]',
  source_revision TEXT,
  ingested_at TEXT NOT NULL,
  validation_status TEXT NOT NULL CHECK (validation_status IN ('valid', 'partial', 'invalid')),
  validation_notes TEXT NOT NULL DEFAULT '[]',
  UNIQUE (skill_id, content_sha256)
);

CREATE TABLE IF NOT EXISTS skill_source_snapshots (
  artifact_id TEXT PRIMARY KEY REFERENCES skill_artifacts(artifact_id),
  original_content TEXT NOT NULL,
  original_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skill_review_queue (
  review_id TEXT PRIMARY KEY,
  skill_id TEXT REFERENCES skills_registry(skill_id),
  source_id TEXT NOT NULL REFERENCES skill_sources(source_id),
  source_path TEXT,
  reason TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_skills_registry_name ON skills_registry(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_skills_registry_source ON skills_registry(source_id);
CREATE INDEX IF NOT EXISTS idx_skills_registry_path ON skills_registry(source_path COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_skills_registry_status ON skills_registry(status);
CREATE INDEX IF NOT EXISTS idx_skills_registry_version ON skills_registry(version);
CREATE INDEX IF NOT EXISTS idx_skill_artifacts_skill ON skill_artifacts(skill_id);
CREATE INDEX IF NOT EXISTS idx_skill_review_status ON skill_review_queue(status);
CREATE INDEX IF NOT EXISTS idx_skill_review_skill ON skill_review_queue(skill_id);
`;

export interface SourceInput {
  sourceId?: string;
  sourceType?: SkillSourceType;
  displayName?: string;
  locator?: string;
  accessMode?: string;
}

export interface SkillIngestItem {
  path: string;
  content: string;
  revision?: string | null;
}

export interface IngestRequest {
  source: SourceInput;
  items: SkillIngestItem[];
}

export type IngestAction = 'created' | 'revision' | 'reverted' | 'duplicate_skipped';

export interface IngestItemResult {
  source_path: string;
  source_revision: string | null;
  skill_id: string;
  current_artifact_id: string | null;
  content_sha256: string | null;
  validation_status: ValidationStatus | null;
  action: IngestAction;
  artifact_created: boolean;
  duplicate_skipped: boolean;
  record: SkillRecord;
}

export interface IngestSummary {
  items_received: number;
  skills_processed: number;
  valid: number;
  partial: number;
  invalid: number;
  created_skills: number;
  updated_skills: number;
  artifacts_created: number;
  duplicates_skipped: number;
  review_entries: number;
  parse_errors: number;
}

export interface IngestError {
  source_path: string;
  reason: ReviewReason;
  details: string;
}

export interface IngestResult {
  source: SkillSource;
  summary: IngestSummary;
  items: IngestItemResult[];
  review_entries: ReviewQueueEntry[];
  errors: IngestError[];
}

export interface SkillQueryFilters {
  name?: string;
  nameExact?: string;
  trigger?: string;
  capabilityTag?: string;
  sourceId?: string;
  source?: string;
  sourcePath?: string;
  version?: string;
  validationStatus?: ValidationStatus;
  status?: RegistryStatus;
  limit?: number;
  offset?: number;
}

export interface SkillQueryResult {
  total: number;
  limit: number;
  offset: number;
  records: SkillRecord[];
}

interface SourceRow {
  source_id: string;
  source_type: SkillSourceType;
  display_name: string;
  locator: string;
  access_mode: string;
  enabled: number;
  created_at: string;
}

interface RegistryRow {
  skill_id: string;
  name: string;
  description: string;
  version: string | null;
  triggers: string;
  capability_tags: string;
  source_id: string;
  source_path: string;
  current_artifact_id: string | null;
  status: RegistryStatus;
  created_at: string;
  updated_at: string;
}

interface ArtifactRow {
  artifact_id: string;
  skill_id: string;
  content_sha256: string;
  normalized_body: string;
  frontmatter: string;
  required_tools: string;
  procedure_steps: string;
  source_revision: string | null;
  ingested_at: string;
  validation_status: ValidationStatus;
  validation_notes: string;
}

interface RecordRow extends RegistryRow {
  source_type: SkillSourceType;
  display_name: string;
  locator: string;
  access_mode: string;
  content_sha256: string | null;
  required_tools: string | null;
  procedure_steps: string | null;
  source_revision: string | null;
  validation_status: ValidationStatus | null;
  validation_notes: string | null;
}

interface ReviewRow {
  review_id: string;
  skill_id: string | null;
  source_id: string;
  source_path: string | null;
  reason: ReviewReason;
  details: string;
  status: 'open' | 'resolved';
  created_at: string;
  resolved_at: string | null;
}

function parseJsonValue<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapSource(row: SourceRow): SkillSource {
  return {
    source_id: row.source_id,
    source_type: row.source_type,
    display_name: row.display_name,
    locator: row.locator,
    access_mode: row.access_mode,
    enabled: Number(row.enabled) === 1,
    created_at: row.created_at,
  };
}

function mapReview(row: ReviewRow): ReviewQueueEntry {
  return {
    review_id: row.review_id,
    skill_id: row.skill_id,
    source_id: row.source_id,
    source_path: row.source_path,
    reason: row.reason,
    details: row.details,
    status: row.status,
    created_at: row.created_at,
    resolved_at: row.resolved_at,
  };
}

function mapRecord(row: RecordRow): SkillRecord {
  return {
    skill_id: row.skill_id,
    name: row.name,
    description: row.description,
    version: row.version,
    triggers: parseJsonValue<string[]>(row.triggers, []),
    capability_tags: parseJsonValue<string[]>(row.capability_tags, []),
    source: {
      source_id: row.source_id,
      source_type: row.source_type,
      display_name: row.display_name,
      locator: row.locator,
      access_mode: row.access_mode,
      source_path: row.source_path,
      source_revision: row.source_revision,
    },
    current_artifact_id: row.current_artifact_id,
    content_sha256: row.content_sha256,
    validation_status: row.validation_status,
    validation_notes: parseJsonValue<string[]>(row.validation_notes, []),
    required_tools: parseJsonValue<string[]>(row.required_tools, []),
    procedure_steps: parseJsonValue<ProcedureStep[]>(row.procedure_steps, []),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapArtifactRow(row: ArtifactRow): SkillArtifactDetail {
  return {
    artifact_id: row.artifact_id,
    skill_id: row.skill_id,
    content_sha256: row.content_sha256,
    normalized_body: row.normalized_body,
    frontmatter: parseJsonValue<Frontmatter>(row.frontmatter, {}),
    required_tools: parseJsonValue<string[]>(row.required_tools, []),
    procedure_steps: parseJsonValue<ProcedureStep[]>(row.procedure_steps, []),
    source_revision: row.source_revision,
    ingested_at: row.ingested_at,
    validation_status: row.validation_status,
    validation_notes: parseJsonValue<string[]>(row.validation_notes, []),
    is_current: false,
    original_content: null,
  };
}

function addParsedIssue(parsed: ParsedSkill, reason: ReviewReason, details: string): void {
  if (
    parsed.review_reasons.some(
      (entry) => entry.reason === reason && entry.details === details,
    )
  ) {
    return;
  }
  parsed.review_reasons.push({ reason, details });
  parsed.validation_notes.push(details);
  if (parsed.validation_status === 'valid') {
    if (!parsed.normalized_body || !parsed.name) parsed.validation_status = 'invalid';
    else parsed.validation_status = 'partial';
  }
}

const RECORD_COLUMNS = `r.skill_id, r.name, r.description, r.version, r.triggers, r.capability_tags,
  r.source_id, r.source_path, r.current_artifact_id, r.status, r.created_at, r.updated_at,
  s.source_type, s.display_name, s.locator, s.access_mode,
  a.content_sha256, a.required_tools, a.procedure_steps, a.source_revision,
  a.validation_status, a.validation_notes`;

const RECORD_FROM = `FROM skills_registry r
  JOIN skill_sources s ON s.source_id = r.source_id
  LEFT JOIN skill_artifacts a ON a.artifact_id = r.current_artifact_id`;

const ARTIFACT_COLUMNS = `artifact_id, skill_id, content_sha256, normalized_body, frontmatter,
  required_tools, procedure_steps, source_revision, ingested_at, validation_status, validation_notes`;

function escapeLike(value: string): string {
  return `%${value.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
}

function boundedLimit(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 50;
  return Math.min(200, Math.max(1, Math.trunc(value)));
}

function boundedOffset(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

export class SkillRegistryStore {
  private readonly db: SqliteDatabase;

  private constructor(db: SqliteDatabase) {
    this.db = db;
  }

  static async open(location: string): Promise<SkillRegistryStore> {
    if (location !== ':memory:') {
      mkdirSync(path.dirname(path.resolve(location)), { recursive: true });
    }
    const db = await openSqlite(location);
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    if (location !== ':memory:') {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    }
    db.exec(REGISTRY_SCHEMA);
    return new SkillRegistryStore(db);
  }

  close(): void {
    this.db.close();
  }

  private runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // The original error is more useful than a rollback error.
      }
      throw error;
    }
  }

  getSource(sourceId: string): SkillSource | null {
    const row = this.db.get<SourceRow>(
      `SELECT source_id, source_type, display_name, locator, access_mode, enabled, created_at
       FROM skill_sources WHERE source_id = ?`,
      [sourceId],
    );
    return row ? mapSource(row) : null;
  }

  listSources(): SkillSource[] {
    return this.db
      .all<SourceRow>(
        `SELECT source_id, source_type, display_name, locator, access_mode, enabled, created_at
         FROM skill_sources ORDER BY created_at DESC, display_name COLLATE NOCASE ASC`,
      )
      .map(mapSource);
  }

  private ensureSource(input: SourceInput, now: string): SkillSource {
    if (input.sourceId !== undefined && input.sourceId !== '') {
      const existing = this.getSource(input.sourceId);
      if (!existing) throw new SkillRegistryError('Skill source not found.', 404);
      return existing;
    }

    const sourceType = input.sourceType;
    if (sourceType === 'repository_connector') {
      throw new SkillRegistryError(
        'Repository connectors are not enabled in this MVP. Upload a user-authorized copy instead.',
        400,
      );
    }
    if (sourceType !== 'local_file' && sourceType !== 'spreadsheet') {
      throw new SkillRegistryError(
        'sourceType must be "local_file" or "spreadsheet".',
        400,
      );
    }
    const displayName = (input.displayName ?? '').trim();
    const locator = (input.locator ?? '').trim();
    if (!displayName) throw new SkillRegistryError('source.displayName is required.', 400);
    if (displayName.length > 160) {
      throw new SkillRegistryError('source.displayName must be 160 characters or fewer.', 400);
    }
    if (!locator) throw new SkillRegistryError('source.locator is required.', 400);
    if (locator.length > 1000) {
      throw new SkillRegistryError('source.locator must be 1000 characters or fewer.', 400);
    }
    const accessMode = (input.accessMode ?? 'read-only (user-provided copy)').trim();
    if (!accessMode) throw new SkillRegistryError('source.accessMode cannot be empty.', 400);
    if (accessMode.length > 120) {
      throw new SkillRegistryError('source.accessMode must be 120 characters or fewer.', 400);
    }

    const source: SkillSource = {
      source_id: randomUUID(),
      source_type: sourceType,
      display_name: displayName,
      locator,
      access_mode: accessMode,
      enabled: true,
      created_at: now,
    };
    this.db.run(
      `INSERT INTO skill_sources
       (source_id, source_type, display_name, locator, access_mode, enabled, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
      [
        source.source_id,
        source.source_type,
        source.display_name,
        source.locator,
        source.access_mode,
        source.created_at,
      ],
    );
    return source;
  }

  setSourceEnabled(sourceId: string, enabled: boolean): SkillSource {
    const result = this.db.run('UPDATE skill_sources SET enabled = ? WHERE source_id = ?', [
      enabled ? 1 : 0,
      sourceId,
    ]);
    if (result.changes === 0) throw new SkillRegistryError('Skill source not found.', 404);
    return this.getSource(sourceId)!;
  }

  private registryRowsForSource(sourceId: string): RegistryRow[] {
    return this.db.all<RegistryRow>(
      `SELECT skill_id, name, description, version, triggers, capability_tags, source_id,
              source_path, current_artifact_id, status, created_at, updated_at
       FROM skills_registry WHERE source_id = ? ORDER BY created_at ASC, rowid ASC`,
      [sourceId],
    );
  }

  private getArtifactRow(artifactId: string): ArtifactRow | null {
    return (
      this.db.get<ArtifactRow>(
        `SELECT ${ARTIFACT_COLUMNS} FROM skill_artifacts WHERE artifact_id = ?`,
        [artifactId],
      ) ?? null
    );
  }

  private insertReviewEntry(
    skillId: string | null,
    sourceId: string,
    sourcePath: string | null,
    reason: ReviewReason,
    details: string,
    now: string,
  ): ReviewQueueEntry {
    const entry: ReviewQueueEntry = {
      review_id: randomUUID(),
      skill_id: skillId,
      source_id: sourceId,
      source_path: sourcePath,
      reason,
      details,
      status: 'open',
      created_at: now,
      resolved_at: null,
    };
    this.db.run(
      `INSERT INTO skill_review_queue
       (review_id, skill_id, source_id, source_path, reason, details, status, created_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, NULL)`,
      [
        entry.review_id,
        entry.skill_id,
        entry.source_id,
        entry.source_path,
        entry.reason,
        entry.details,
        entry.created_at,
      ],
    );
    return entry;
  }

  private updateRegistryRow(
    skillId: string,
    parsed: ParsedSkill,
    artifactId: string,
    status: RegistryStatus,
    now: string,
  ): void {
    this.db.run(
      `UPDATE skills_registry
       SET name = ?, description = ?, version = ?, triggers = ?, capability_tags = ?,
           source_path = ?, current_artifact_id = ?, status = ?, updated_at = ?
       WHERE skill_id = ?`,
      [
        parsed.name,
        parsed.description,
        parsed.version,
        JSON.stringify(parsed.triggers),
        JSON.stringify(parsed.capability_tags),
        parsed.source_path,
        artifactId,
        status,
        now,
        skillId,
      ],
    );
  }

  private processParsedSkill(
    source: SkillSource,
    parsed: ParsedSkill,
    ctxAmbiguous: boolean,
    now: string,
  ): {
    action: IngestAction;
    artifactCreated: boolean;
    duplicateSkipped: boolean;
    record: SkillRecord;
    reviewEntries: ReviewQueueEntry[];
  } {
    return this.runInTransaction(() => {
      const nameKey = normalizeSkillNameKey(parsed.name);
      const sourceRows = this.registryRowsForSource(source.source_id);
      const byName = nameKey
        ? sourceRows.filter((row) => normalizeSkillNameKey(row.name) === nameKey)
        : [];
      let ambiguous = ctxAmbiguous;
      if (byName.length > 1 && !ambiguous) {
        ambiguous = true;
        addParsedIssue(
          parsed,
          'ambiguous_name',
          `Ambiguous skill name "${parsed.name}": the source already has multiple skills with this name. Use unique skill names or place each variant in its own source.`,
        );
      }

      let existing: RegistryRow | undefined;
      if (ambiguous || !nameKey) {
        existing = byName.find((row) => row.source_path === parsed.source_path);
      } else if (byName.length === 1) {
        existing = byName[0];
      }

      const digest = computeBodySha256(parsed.normalized_body);

      if (existing?.current_artifact_id) {
        const current = this.getArtifactRow(existing.current_artifact_id);
        if (current && current.content_sha256 === digest) {
          return {
            action: 'duplicate_skipped' as IngestAction,
            artifactCreated: false,
            duplicateSkipped: true,
            record: this.getSkillRecord(existing.skill_id)!,
            reviewEntries: [] as ReviewQueueEntry[],
          };
        }
      }

      const existingByDigest = existing
        ? this.db.get<ArtifactRow>(
            `SELECT ${ARTIFACT_COLUMNS} FROM skill_artifacts WHERE skill_id = ? AND content_sha256 = ?`,
            [existing.skill_id, digest],
          )
        : undefined;

      const skillId = existing?.skill_id ?? randomUUID();
      if (!existing) {
        this.db.run(
          `INSERT INTO skills_registry
           (skill_id, name, description, version, triggers, capability_tags, source_id,
            source_path, current_artifact_id, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'needs_review', ?, ?)`,
          [
            skillId,
            parsed.name,
            parsed.description,
            parsed.version,
            JSON.stringify(parsed.triggers),
            JSON.stringify(parsed.capability_tags),
            source.source_id,
            parsed.source_path,
            now,
            now,
          ],
        );
      }

      let artifactId: string;
      let action: IngestAction;
      let artifactCreated = false;
      if (existingByDigest) {
        artifactId = existingByDigest.artifact_id;
        action = 'reverted';
      } else {
        artifactId = randomUUID();
        action = existing ? 'revision' : 'created';
        artifactCreated = true;
        this.db.run(
          `INSERT INTO skill_artifacts
           (artifact_id, skill_id, content_sha256, normalized_body, frontmatter, required_tools,
            procedure_steps, source_revision, ingested_at, validation_status, validation_notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            artifactId,
            skillId,
            digest,
            parsed.normalized_body,
            JSON.stringify(parsed.frontmatter),
            JSON.stringify(parsed.required_tools),
            JSON.stringify(parsed.procedure_steps),
            parsed.source_revision,
            now,
            parsed.validation_status,
            JSON.stringify(parsed.validation_notes),
          ],
        );
        this.db.run(
          `INSERT INTO skill_source_snapshots
           (artifact_id, original_content, original_sha256, created_at)
           VALUES (?, ?, ?, ?)`,
          [artifactId, parsed.raw_source, computeBodySha256(parsed.raw_source), now],
        );
      }

      const reasons = parsed.review_reasons;
      const registryStatus: RegistryStatus =
        reasons.length > 0 || parsed.validation_status !== 'valid' ? 'needs_review' : 'active';
      this.updateRegistryRow(skillId, parsed, artifactId, registryStatus, now);

      if (existing) {
        this.db.run(
          `UPDATE skill_review_queue
           SET status = 'resolved', resolved_at = ?
           WHERE skill_id = ? AND status = 'open'`,
          [now, skillId],
        );
      }
      const reviewEntries: ReviewQueueEntry[] = [];
      for (const reason of reasons) {
        reviewEntries.push(
          this.insertReviewEntry(
            skillId,
            source.source_id,
            parsed.source_path,
            reason.reason,
            reason.details,
            now,
          ),
        );
      }

      return {
        action,
        artifactCreated,
        duplicateSkipped: false,
        record: this.getSkillRecord(skillId)!,
        reviewEntries,
      };
    });
  }

  ingest(input: IngestRequest, now = new Date().toISOString()): IngestResult {
    const source = this.ensureSource(input.source, now);
    if (!source.enabled) {
      throw new SkillRegistryError('This skill source is disabled for ingestion.', 403);
    }
    if (source.source_type === 'repository_connector') {
      throw new SkillRegistryError(
        'Repository connectors are not enabled in this MVP. Upload a user-authorized copy instead.',
        400,
      );
    }

    interface Context {
      parsed: ParsedSkill;
      ambiguous: boolean;
    }

    const contexts: Context[] = [];
    const errors: IngestError[] = [];
    const reviewEntries: ReviewQueueEntry[] = [];
    const summary: IngestSummary = {
      items_received: input.items.length,
      skills_processed: 0,
      valid: 0,
      partial: 0,
      invalid: 0,
      created_skills: 0,
      updated_skills: 0,
      artifacts_created: 0,
      duplicates_skipped: 0,
      review_entries: 0,
      parse_errors: 0,
    };

    for (let index = 0; index < input.items.length; index += 1) {
      const item = input.items[index];
      const rawPath = (item.path ?? '').trim();
      if (source.source_type === 'local_file') {
        const effectivePath = rawPath || `(missing path)#item=${index + 1}`;
        const parsed = parseSkillFile(item.content, {
          sourcePath: effectivePath,
          sourceRevision: item.revision ?? null,
        });
        if (!rawPath) {
          addParsedIssue(
            parsed,
            'missing_provenance',
            `File item ${index + 1} has no source path. Provide a path so the skill keeps its provenance.`,
          );
        }
        contexts.push({ parsed, ambiguous: false });
        continue;
      }

      const effectiveFilePath = rawPath || `(missing path)#item=${index + 1}`;
      const spreadsheet = parseSkillSpreadsheetCsv(item.content, {
        sourcePath: effectiveFilePath,
        sourceRevision: item.revision ?? null,
      });
      if (spreadsheet.fatalError) {
        summary.parse_errors += 1;
        errors.push({
          source_path: effectiveFilePath,
          reason: spreadsheet.fatalError.reason,
          details: spreadsheet.fatalError.details,
        });
        const entry = this.runInTransaction(() =>
          this.insertReviewEntry(
            null,
            source.source_id,
            effectiveFilePath,
            spreadsheet.fatalError!.reason,
            spreadsheet.fatalError!.details,
            now,
          ),
        );
        reviewEntries.push(entry);
        continue;
      }
      for (const parsed of spreadsheet.skills) {
        if (!rawPath) {
          addParsedIssue(
            parsed,
            'missing_provenance',
            `Spreadsheet item ${index + 1} has no file path. Provide a path so the skill keeps its provenance.`,
          );
        }
        contexts.push({ parsed, ambiguous: false });
      }
    }

    // Duplicate names with different paths inside one import are ambiguous. Retain all
    // records, but send each one to the review queue instead of merging them silently.
    const nameGroups = new Map<string, Context[]>();
    for (const context of contexts) {
      const key = normalizeSkillNameKey(context.parsed.name);
      if (!key) continue;
      const group = nameGroups.get(key) ?? [];
      group.push(context);
      nameGroups.set(key, group);
    }
    for (const [nameKey, group] of nameGroups) {
      const distinctPaths = new Set(group.map((context) => context.parsed.source_path));
      if (group.length > 1 && distinctPaths.size > 1) {
        for (const context of group) {
          context.ambiguous = true;
          addParsedIssue(
            context.parsed,
            'ambiguous_name',
            `Ambiguous skill name "${context.parsed.name}": this import contains ${group.length} records named "${nameKey}" with different source paths. Rename skills or split the import so each name is unique.`,
          );
        }
      }
    }

    const results: IngestItemResult[] = [];
    for (const context of contexts) {
      const processed = this.processParsedSkill(
        source,
        context.parsed,
        context.ambiguous,
        now,
      );
      results.push({
        source_path: processed.record.source.source_path,
        source_revision: processed.record.source.source_revision,
        skill_id: processed.record.skill_id,
        current_artifact_id: processed.record.current_artifact_id,
        content_sha256: processed.record.content_sha256,
        validation_status: processed.record.validation_status,
        action: processed.action,
        artifact_created: processed.artifactCreated,
        duplicate_skipped: processed.duplicateSkipped,
        record: processed.record,
      });
      reviewEntries.push(...processed.reviewEntries);
      summary.skills_processed += 1;
      if (processed.record.validation_status === 'valid') summary.valid += 1;
      else if (processed.record.validation_status === 'partial') summary.partial += 1;
      else summary.invalid += 1;
      if (processed.action === 'created') summary.created_skills += 1;
      if (processed.action === 'revision' || processed.action === 'reverted') {
        summary.updated_skills += 1;
      }
      if (processed.artifactCreated) summary.artifacts_created += 1;
      if (processed.duplicateSkipped) summary.duplicates_skipped += 1;
    }
    summary.review_entries = reviewEntries.length;

    return { source, summary, items: results, review_entries: reviewEntries, errors };
  }

  getSkillRecord(skillId: string): SkillRecord | null {
    const row = this.db.get<RecordRow>(
      `SELECT ${RECORD_COLUMNS} ${RECORD_FROM} WHERE r.skill_id = ?`,
      [skillId],
    );
    return row ? mapRecord(row) : null;
  }

  private buildWhere(filters: SkillQueryFilters): { clause: string; params: unknown[] } {
    const conditions: string[] = [];
    const params: unknown[] = [];
    const likeEscape = "ESCAPE '\\'";

    if (filters.name?.trim()) {
      conditions.push(`lower(r.name) LIKE ? ${likeEscape}`);
      params.push(escapeLike(filters.name.trim()));
    }
    if (filters.nameExact?.trim()) {
      conditions.push('lower(trim(r.name)) = lower(trim(?))');
      params.push(filters.nameExact.trim());
    }
    if (filters.trigger?.trim()) {
      conditions.push(
        `EXISTS (SELECT 1 FROM json_each(r.triggers) je WHERE lower(CAST(je.value AS TEXT)) LIKE ? ${likeEscape})`,
      );
      params.push(escapeLike(filters.trigger.trim()));
    }
    if (filters.capabilityTag?.trim()) {
      const normalized = normalizeCapabilityTag(filters.capabilityTag) || filters.capabilityTag.trim().toLowerCase();
      conditions.push(
        'EXISTS (SELECT 1 FROM json_each(r.capability_tags) je WHERE lower(trim(CAST(je.value AS TEXT))) = ?)',
      );
      params.push(normalized);
    }
    if (filters.sourceId?.trim()) {
      conditions.push('r.source_id = ?');
      params.push(filters.sourceId.trim());
    }
    if (filters.source?.trim()) {
      conditions.push(
        `(lower(s.display_name) LIKE ? ${likeEscape} OR lower(s.source_id) = lower(?))`,
      );
      params.push(escapeLike(filters.source.trim()), filters.source.trim());
    }
    if (filters.sourcePath?.trim()) {
      conditions.push(`lower(r.source_path) LIKE ? ${likeEscape}`);
      params.push(escapeLike(filters.sourcePath.trim()));
    }
    if (filters.version?.trim()) {
      conditions.push("COALESCE(r.version, '') = ?");
      params.push(filters.version.trim());
    }
    if (filters.validationStatus) {
      conditions.push('a.validation_status = ?');
      params.push(filters.validationStatus);
    }
    if (filters.status) {
      conditions.push('r.status = ?');
      params.push(filters.status);
    }
    return {
      clause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
      params,
    };
  }

  private queryRows(
    filters: SkillQueryFilters,
    limit: number,
    offset: number,
  ): { total: number; records: SkillRecord[] } {
    const { clause, params } = this.buildWhere(filters);
    const countRow = this.db.get<{ count: number | bigint }>(
      `SELECT COUNT(*) AS count ${RECORD_FROM} ${clause}`,
      params,
    );
    const rows = this.db.all<RecordRow>(
      `SELECT ${RECORD_COLUMNS} ${RECORD_FROM} ${clause}
       ORDER BY r.updated_at DESC, r.name COLLATE NOCASE ASC, r.skill_id ASC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    return {
      total: Number(countRow?.count ?? 0),
      records: rows.map(mapRecord),
    };
  }

  query(filters: SkillQueryFilters = {}): SkillQueryResult {
    const limit = boundedLimit(filters.limit);
    const offset = boundedOffset(filters.offset);
    const { total, records } = this.queryRows(filters, limit, offset);
    return { total, limit, offset, records };
  }

  exportProjected(
    filters: SkillQueryFilters,
    fields: readonly SkillExportField[],
  ): { total: number; records: Record<string, unknown>[]; sourceRecords: SkillRecord[] } {
    const limit = 200;
    let offset = 0;
    const sourceRecords: SkillRecord[] = [];
    let total = 0;
    // Exports fetch in pages so large registries do not need one oversized query.
    for (;;) {
      const page = this.queryRows(filters, limit, offset);
      total = page.total;
      sourceRecords.push(...page.records);
      offset += page.records.length;
      if (page.records.length < limit || offset >= total) break;
    }
    return {
      total,
      sourceRecords,
      records: sourceRecords.map((record) => projectSkillRecord(record, fields)),
    };
  }

  getSkillArtifacts(skillId: string, includeOriginal = false): SkillArtifactDetail[] {
    const rows = this.db.all<
      ArtifactRow & { snapshot_content: string | null; is_current: number | bigint }
    >(
      `SELECT a.artifact_id, a.skill_id, a.content_sha256, a.normalized_body, a.frontmatter,
              a.required_tools, a.procedure_steps, a.source_revision, a.ingested_at,
              a.validation_status, a.validation_notes,
              snap.original_content AS snapshot_content,
              CASE WHEN a.artifact_id = r.current_artifact_id THEN 1 ELSE 0 END AS is_current
       FROM skill_artifacts a
       JOIN skills_registry r ON r.skill_id = a.skill_id
       LEFT JOIN skill_source_snapshots snap ON snap.artifact_id = a.artifact_id
       WHERE a.skill_id = ?
       ORDER BY a.ingested_at ASC, a.rowid ASC`,
      [skillId],
    );
    return rows.map((row) => ({
      ...mapArtifactRow(row),
      is_current: Number(row.is_current) === 1,
      original_content: includeOriginal ? row.snapshot_content : null,
    }));
  }

  listReviewQueue(status: 'open' | 'resolved' | 'all' = 'open'): ReviewQueueEntry[] {
    const rows =
      status === 'all'
        ? this.db.all<ReviewRow>(
            `SELECT review_id, skill_id, source_id, source_path, reason, details, status,
                    created_at, resolved_at
             FROM skill_review_queue ORDER BY created_at DESC, rowid DESC`,
          )
        : this.db.all<ReviewRow>(
            `SELECT review_id, skill_id, source_id, source_path, reason, details, status,
                    created_at, resolved_at
             FROM skill_review_queue WHERE status = ? ORDER BY created_at DESC, rowid DESC`,
            [status],
          );
    return rows.map(mapReview);
  }
}
