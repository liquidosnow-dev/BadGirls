import type express from 'express';
import {
  DEFAULT_SKILL_EXPORT_FIELDS,
  REGISTRY_STATUSES,
  SKILL_EXPORT_FIELDS,
  SKILL_SOURCE_TYPES,
  VALIDATION_STATUSES,
  formatSkillExportCsv,
  normalizeCapabilityTag,
  type RegistryStatus,
  type SkillExportField,
  type SkillSourceType,
  type ValidationStatus,
} from '../domain/skillRegistry';
import {
  SkillRegistryError,
  type SkillIngestItem,
  type SkillQueryFilters,
  type SkillRegistryStore,
  type SourceInput,
} from './skillRegistryStore';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

const MAX_INGEST_ITEMS = 200;
const MAX_ITEM_CHARS = 512 * 1024;
const MAX_TOTAL_CHARS = 5 * 1024 * 1024;
const MAX_PATH_CHARS = 500;
const MAX_REVISION_CHARS = 200;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function queryFirst(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

function requireUuid(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new SkillRegistryError(`${fieldName} must be a UUID.`, 400);
  }
  return value;
}

function requireCleanText(
  value: unknown,
  fieldName: string,
  maxLength: number,
  allowEmpty = false,
): string {
  if (typeof value !== 'string') {
    throw new SkillRegistryError(`${fieldName} must be a string.`, 400);
  }
  const trimmed = value.trim();
  if (!allowEmpty && !trimmed) {
    throw new SkillRegistryError(`${fieldName} is required.`, 400);
  }
  if (trimmed.length > maxLength) {
    throw new SkillRegistryError(`${fieldName} must be ${maxLength} characters or fewer.`, 400);
  }
  if (CONTROL_CHAR_RE.test(trimmed)) {
    throw new SkillRegistryError(`${fieldName} must not contain control characters.`, 400);
  }
  return trimmed;
}

function parseFilters(req: express.Request, includePaging: boolean): SkillQueryFilters {
  const filters: SkillQueryFilters = {};
  const name = queryFirst(req.query.name);
  if (name !== undefined && name !== '') filters.name = name;
  const nameExact = queryFirst(req.query.nameExact);
  if (nameExact !== undefined && nameExact !== '') filters.nameExact = nameExact;
  const trigger = queryFirst(req.query.trigger);
  if (trigger !== undefined && trigger !== '') filters.trigger = trigger;
  const capabilityTag = queryFirst(req.query.capabilityTag);
  if (capabilityTag !== undefined && capabilityTag !== '') {
    if (!normalizeCapabilityTag(capabilityTag)) {
      throw new SkillRegistryError(
        'capabilityTag must contain at least one letter or digit.',
        400,
      );
    }
    filters.capabilityTag = capabilityTag;
  }
  const sourceId = queryFirst(req.query.sourceId);
  if (sourceId !== undefined && sourceId !== '') {
    filters.sourceId = requireUuid(sourceId, 'sourceId');
  }
  const source = queryFirst(req.query.source);
  if (source !== undefined && source !== '') filters.source = source;
  const sourcePath = queryFirst(req.query.sourcePath);
  if (sourcePath !== undefined && sourcePath !== '') filters.sourcePath = sourcePath;
  const version = queryFirst(req.query.version);
  if (version !== undefined && version !== '') filters.version = version;

  const validationStatus = queryFirst(req.query.validationStatus);
  if (validationStatus !== undefined && validationStatus !== '') {
    if (!(VALIDATION_STATUSES as readonly string[]).includes(validationStatus)) {
      throw new SkillRegistryError(
        `validationStatus must be one of: ${VALIDATION_STATUSES.join(', ')}.`,
        400,
      );
    }
    filters.validationStatus = validationStatus as ValidationStatus;
  }
  const status = queryFirst(req.query.status);
  if (status !== undefined && status !== '') {
    if (!(REGISTRY_STATUSES as readonly string[]).includes(status)) {
      throw new SkillRegistryError(`status must be one of: ${REGISTRY_STATUSES.join(', ')}.`, 400);
    }
    filters.status = status as RegistryStatus;
  }

  if (includePaging) {
    const rawLimit = queryFirst(req.query.limit);
    if (rawLimit !== undefined && rawLimit !== '') {
      if (!/^\d+$/.test(rawLimit)) {
        throw new SkillRegistryError('limit must be an integer from 1 to 200.', 400);
      }
      const limit = Number(rawLimit);
      if (limit < 1 || limit > 200) {
        throw new SkillRegistryError('limit must be an integer from 1 to 200.', 400);
      }
      filters.limit = limit;
    }
    const rawOffset = queryFirst(req.query.offset);
    if (rawOffset !== undefined && rawOffset !== '') {
      if (!/^\d+$/.test(rawOffset)) {
        throw new SkillRegistryError('offset must be a non-negative integer.', 400);
      }
      filters.offset = Number(rawOffset);
    }
  }
  return filters;
}

function parseExportFields(req: express.Request): readonly SkillExportField[] {
  const raw = queryFirst(req.query.fields);
  if (raw === undefined || raw.trim() === '') return DEFAULT_SKILL_EXPORT_FIELDS;
  const requested = raw
    .split(',')
    .map((field) => field.trim())
    .filter(Boolean);
  if (requested.length === 0) {
    throw new SkillRegistryError('fields must list at least one export field.', 400);
  }
  const allowed = new Set<string>(SKILL_EXPORT_FIELDS);
  const invalid = requested.filter((field) => !allowed.has(field));
  if (invalid.length > 0) {
    throw new SkillRegistryError(
      `Unknown export field(s): ${invalid.join(', ')}. Allowed fields: ${SKILL_EXPORT_FIELDS.join(', ')}.`,
      400,
    );
  }
  return Array.from(new Set(requested)) as SkillExportField[];
}

function parseSourceInput(rawSource: unknown): SourceInput {
  if (!isPlainObject(rawSource)) {
    throw new SkillRegistryError('source must be an object.', 400);
  }

  const hasSourceId = typeof rawSource.sourceId === 'string' && rawSource.sourceId.trim() !== '';
  if (hasSourceId) {
    return { sourceId: requireUuid(String(rawSource.sourceId).trim(), 'source.sourceId') };
  }

  if (typeof rawSource.sourceType !== 'string') {
    throw new SkillRegistryError('source.sourceType is required.', 400);
  }
  if (!(SKILL_SOURCE_TYPES as readonly string[]).includes(rawSource.sourceType)) {
    throw new SkillRegistryError(
      `source.sourceType must be one of: ${SKILL_SOURCE_TYPES.join(', ')}.`,
      400,
    );
  }
  const sourceType = rawSource.sourceType as SkillSourceType;
  if (sourceType === 'repository_connector') {
    throw new SkillRegistryError(
      'Repository connectors are not enabled in this MVP. Upload a user-authorized file or spreadsheet instead.',
      400,
    );
  }

  return {
    sourceType,
    displayName: requireCleanText(rawSource.displayName, 'source.displayName', 160),
    locator: requireCleanText(rawSource.locator, 'source.locator', 1000),
    accessMode:
      rawSource.accessMode === undefined
        ? 'read-only (user-provided copy)'
        : requireCleanText(rawSource.accessMode, 'source.accessMode', 120),
  };
}

function parseIngestItems(rawItems: unknown): SkillIngestItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new SkillRegistryError('items must be a non-empty array.', 400);
  }
  if (rawItems.length > MAX_INGEST_ITEMS) {
    throw new SkillRegistryError(`items must contain ${MAX_INGEST_ITEMS} entries or fewer.`, 400);
  }

  const items: SkillIngestItem[] = [];
  let totalChars = 0;
  rawItems.forEach((rawItem, index) => {
    if (!isPlainObject(rawItem)) {
      throw new SkillRegistryError(`items[${index}] must be an object.`, 400);
    }
    const itemPath = requireCleanText(
      rawItem.path,
      `items[${index}].path`,
      MAX_PATH_CHARS,
      true,
    );
    if (typeof rawItem.content !== 'string') {
      throw new SkillRegistryError(`items[${index}].content must be a string.`, 400);
    }
    if (rawItem.content.length > MAX_ITEM_CHARS) {
      throw new SkillRegistryError(
        `items[${index}].content exceeds the ${MAX_ITEM_CHARS}-character limit.`,
        400,
      );
    }
    totalChars += rawItem.content.length;
    if (totalChars > MAX_TOTAL_CHARS) {
      throw new SkillRegistryError(
        `Total item content exceeds the ${MAX_TOTAL_CHARS}-character limit.`,
        400,
      );
    }

    let revision: string | null = null;
    if (rawItem.revision !== undefined && rawItem.revision !== null) {
      revision = requireCleanText(
        rawItem.revision,
        `items[${index}].revision`,
        MAX_REVISION_CHARS,
        true,
      ) || null;
    }
    items.push({ path: itemPath, content: rawItem.content, revision });
  });
  return items;
}

type Handler = (req: express.Request, res: express.Response) => void | Promise<void>;

export function registerSkillRegistryRoutes(
  app: express.Express,
  store: SkillRegistryStore,
): void {
  const handle = (fn: Handler): express.RequestHandler => (req, res, next) => {
    Promise.resolve()
      .then(() => fn(req, res))
      .catch((error: unknown) => {
        if (res.headersSent) {
          next(error);
          return;
        }
        if (error instanceof SkillRegistryError) {
          res.status(error.status).json({ error: error.message });
          return;
        }
        console.error('Skill registry request failed.');
        res.status(500).json({ error: 'Skill registry operation failed.' });
      });
  };

  app.use('/api/skills', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Query records with SQL filters.
  app.get(
    '/api/skills',
    handle((req, res) => {
      const filters = parseFilters(req, true);
      res.json(store.query(filters));
    }),
  );

  // Sources
  app.get(
    '/api/skills/sources',
    handle((_req, res) => {
      res.json({ sources: store.listSources() });
    }),
  );

  app.patch(
    '/api/skills/sources/:sourceId',
    handle((req, res) => {
      const sourceId = requireUuid(req.params.sourceId, 'sourceId');
      const body = isPlainObject(req.body) ? req.body : {};
      if (typeof body.enabled !== 'boolean') {
        throw new SkillRegistryError('enabled must be a boolean.', 400);
      }
      res.json({ source: store.setSourceEnabled(sourceId, body.enabled) });
    }),
  );

  // Review queue
  app.get(
    '/api/skills/review',
    handle((req, res) => {
      const rawStatus = queryFirst(req.query.status) ?? 'open';
      if (rawStatus !== 'open' && rawStatus !== 'resolved' && rawStatus !== 'all') {
        throw new SkillRegistryError('review status must be open, resolved, or all.', 400);
      }
      const entries = store.listReviewQueue(rawStatus);
      res.json({ total: entries.length, entries });
    }),
  );

  // Searchable export, projected to exactly the requested fields.
  app.get(
    '/api/skills/export',
    handle((req, res) => {
      const filters = parseFilters(req, false);
      const fields = parseExportFields(req);
      const format = (queryFirst(req.query.format) ?? 'json').toLowerCase();
      if (format !== 'json' && format !== 'csv') {
        throw new SkillRegistryError('format must be "json" or "csv".', 400);
      }
      const result = store.exportProjected(filters, fields);
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="skill-registry-export.csv"');
        res.send(formatSkillExportCsv(fields, result.sourceRecords));
        return;
      }
      res.json({
        exported_at: new Date().toISOString(),
        fields,
        count: result.records.length,
        records: result.records,
      });
    }),
  );

  // Authorized file or spreadsheet ingestion.
  app.post(
    '/api/skills/ingest',
    handle((req, res) => {
      const body = isPlainObject(req.body) ? req.body : {};
      const source = parseSourceInput(body.source);
      const items = parseIngestItems(body.items);
      const result = store.ingest({ source, items });
      res.status(200).json(result);
    }),
  );

  // Immutable artifact history for one skill.
  app.get(
    '/api/skills/:skillId/artifacts',
    handle((req, res) => {
      const skillId = requireUuid(req.params.skillId, 'skillId');
      const record = store.getSkillRecord(skillId);
      if (!record) throw new SkillRegistryError('Skill not found.', 404);
      const includeOriginal = ['1', 'true'].includes(
        (queryFirst(req.query.include_original) ?? '').toLowerCase(),
      );
      res.json({
        skill_id: skillId,
        artifacts: store.getSkillArtifacts(skillId, includeOriginal),
      });
    }),
  );

  app.get(
    '/api/skills/:skillId',
    handle((req, res) => {
      const skillId = requireUuid(req.params.skillId, 'skillId');
      const record = store.getSkillRecord(skillId);
      if (!record) throw new SkillRegistryError('Skill not found.', 404);
      res.json({ record });
    }),
  );
}
