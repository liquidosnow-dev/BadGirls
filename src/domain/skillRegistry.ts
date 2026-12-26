import { createHash } from 'node:crypto';

export const SKILL_SOURCE_TYPES = ['local_file', 'spreadsheet', 'repository_connector'] as const;
export type SkillSourceType = (typeof SKILL_SOURCE_TYPES)[number];

export const VALIDATION_STATUSES = ['valid', 'partial', 'invalid'] as const;
export type ValidationStatus = (typeof VALIDATION_STATUSES)[number];

export const REGISTRY_STATUSES = ['active', 'archived', 'needs_review'] as const;
export type RegistryStatus = (typeof REGISTRY_STATUSES)[number];

export type ReviewReason =
  | 'frontmatter_parse_error'
  | 'missing_frontmatter'
  | 'missing_name'
  | 'missing_body'
  | 'invalid_field'
  | 'ambiguous_name'
  | 'missing_provenance'
  | 'spreadsheet_parse_error'
  | 'empty_spreadsheet';

export type FrontmatterScalar = string | number | boolean | null;
export type FrontmatterValue =
  | FrontmatterScalar
  | FrontmatterValue[]
  | { [key: string]: FrontmatterValue };
export type Frontmatter = { [key: string]: FrontmatterValue };

export interface ProcedureStep {
  order: number;
  text: string;
  section: string | null;
}

export interface ReviewReasonEntry {
  reason: ReviewReason;
  details: string;
}

export interface ParsedSkill {
  input_kind: 'skill_file' | 'spreadsheet_row';
  name: string;
  description: string;
  version: string | null;
  triggers: string[];
  capability_tags: string[];
  frontmatter: Frontmatter;
  normalized_body: string;
  required_tools: string[];
  procedure_steps: ProcedureStep[];
  source_path: string;
  source_revision: string | null;
  validation_status: ValidationStatus;
  validation_notes: string[];
  review_reasons: ReviewReasonEntry[];
  raw_source: string;
}

export interface SkillSource {
  source_id: string;
  source_type: SkillSourceType;
  display_name: string;
  locator: string;
  access_mode: string;
  enabled: boolean;
  created_at: string;
}

export interface SkillSourceProvenance {
  source_id: string;
  source_type: SkillSourceType;
  display_name: string;
  locator: string;
  access_mode?: string;
  source_path: string;
  source_revision: string | null;
}

export interface SkillRecord {
  skill_id: string;
  name: string;
  description: string;
  version: string | null;
  triggers: string[];
  capability_tags: string[];
  source: SkillSourceProvenance;
  current_artifact_id: string | null;
  content_sha256: string | null;
  validation_status: ValidationStatus | null;
  validation_notes: string[];
  required_tools: string[];
  procedure_steps: ProcedureStep[];
  status: RegistryStatus;
  created_at: string;
  updated_at: string;
}

export interface SkillArtifactDetail {
  artifact_id: string;
  skill_id: string;
  content_sha256: string;
  normalized_body: string;
  frontmatter: Frontmatter;
  required_tools: string[];
  procedure_steps: ProcedureStep[];
  source_revision: string | null;
  ingested_at: string;
  validation_status: ValidationStatus;
  validation_notes: string[];
  is_current: boolean;
  original_content: string | null;
}

export interface ReviewQueueEntry {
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

export const SKILL_EXPORT_FIELDS = [
  'skill_id',
  'name',
  'description',
  'version',
  'triggers',
  'capability_tags',
  'source',
  'current_artifact_id',
  'content_sha256',
  'status',
  'validation_status',
  'validation_notes',
  'required_tools',
  'procedure_steps',
  'created_at',
  'updated_at',
] as const;
export type SkillExportField = (typeof SKILL_EXPORT_FIELDS)[number];

export const DEFAULT_SKILL_EXPORT_FIELDS: readonly SkillExportField[] = [
  'skill_id',
  'name',
  'description',
  'version',
  'triggers',
  'capability_tags',
  'source',
  'current_artifact_id',
  'content_sha256',
  'status',
  'validation_status',
  'validation_notes',
];

const MAX_TRIGGERS = 100;
const MAX_TAGS = 100;
const MAX_TOOLS = 100;
const MAX_STEPS = 500;
const MAX_SPREADSHEET_ROWS = 500;
const MAX_LIST_STRING = 200;
const MAX_STEP_TEXT = 1000;
const DISALLOWED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

// --- Normalization and hashing ---

export function normalizeInstructionBody(body: string): string {
  return body
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function computeBodySha256(normalizedBody: string): string {
  return createHash('sha256').update(normalizedBody, 'utf8').digest('hex');
}

export function normalizeCapabilityTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function normalizeSkillNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function projectSkillRecord(
  record: SkillRecord,
  fields: readonly SkillExportField[],
): Record<string, unknown> {
  const projected: Record<string, unknown> = {};
  for (const field of fields) {
    projected[field] = record[field];
  }
  return projected;
}

function csvExportCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (typeof value === 'string') {
    text = value;
  } else if (typeof value === 'object') {
    text = JSON.stringify(value);
  } else {
    text = String(value);
  }
  // Guard spreadsheet formula execution in downstream CSV consumers.
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function formatSkillExportCsv(
  fields: readonly SkillExportField[],
  records: SkillRecord[],
): string {
  const lines = [fields.map((field) => csvExportCell(field)).join(',')];
  for (const record of records) {
    lines.push(fields.map((field) => csvExportCell(record[field])).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

// --- Minimal safe YAML subset parser for frontmatter ---
// Supports mappings, nested mappings, block/flow lists, quoted strings, comments,
// booleans, null, numbers, and literal/folded block scalars. It never evaluates code.

interface YamlLine {
  lineNo: number;
  raw: string;
  indent: number;
  content: string;
  significant: boolean;
}

function stripYamlComment(text: string): string {
  let quote: '"' | "'" | null = null;
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote === '"') {
      if (ch === '\\') {
        i += 1;
      } else if (ch === '"') {
        quote = null;
      }
      continue;
    }
    if (quote === "'") {
      if (ch === "'" && text[i + 1] === "'") {
        i += 1;
      } else if (ch === "'") {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
    } else if (ch === '#' && (i === 0 || /\s/.test(text[i - 1] ?? ''))) {
      return text.slice(0, i);
    }
  }
  return text;
}

function prepareYamlLines(source: string): YamlLine[] {
  return source.split('\n').map((raw, index) => {
    const leading = /^[ \t]*/.exec(raw)?.[0] ?? '';
    if (leading.includes('\t')) {
      throw new Error(`Line ${index + 1}: tabs are not allowed for YAML indentation.`);
    }
    const indent = leading.length;
    const content = stripYamlComment(raw.slice(indent)).replace(/[ \t]+$/g, '').trim();
    return { lineNo: index + 1, raw, indent, content, significant: content.length > 0 };
  });
}

function isSequenceLine(content: string): boolean {
  return content === '-' || content.startsWith('- ');
}

function findKeyColon(text: string): number {
  let quote: '"' | "'" | null = null;
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote === '"') {
      if (ch === '\\') i += 1;
      else if (ch === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (ch === "'" && text[i + 1] === "'") i += 1;
      else if (ch === "'") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ':' && depth === 0) {
      const next = text[i + 1];
      if (next === undefined || /\s/.test(next)) {
        return i;
      }
    }
  }
  return -1;
}

function splitYamlKeyValue(text: string): { key: string; rest: string } | null {
  if (!text || text.startsWith('[') || text.startsWith('{')) return null;
  const colon = findKeyColon(text);
  if (colon < 0) return null;
  const key = text.slice(0, colon).trim();
  if (!key) return null;
  return { key, rest: text.slice(colon + 1).trimStart() };
}

function findClosingBracket(text: string, startIndex: number, lineNo: number): number {
  const stack: string[] = [];
  let quote: '"' | "'" | null = null;
  for (let i = startIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (quote === '"') {
      if (ch === '\\') i += 1;
      else if (ch === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (ch === "'" && text[i + 1] === "'") i += 1;
      else if (ch === "'") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '[' || ch === '{') {
      stack.push(ch);
    } else if (ch === ']' || ch === '}') {
      const open = stack.pop();
      if ((ch === ']' && open !== '[') || (ch === '}' && open !== '{')) {
        throw new Error(`Line ${lineNo}: mismatched closing bracket "${ch}".`);
      }
      if (stack.length === 0) return i;
    }
  }
  throw new Error(`Line ${lineNo}: unclosed inline value; add the missing closing bracket.`);
}

function splitTopLevel(text: string, separator: string, lineNo: number): string[] {
  const parts: string[] = [];
  let start = 0;
  let quote: '"' | "'" | null = null;
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote === '"') {
      if (ch === '\\') i += 1;
      else if (ch === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (ch === "'" && text[i + 1] === "'") i += 1;
      else if (ch === "'") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ']' || ch === '}') {
      depth -= 1;
      if (depth < 0) throw new Error(`Line ${lineNo}: mismatched closing bracket "${ch}".`);
    } else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function parseQuotedString(text: string, lineNo: number): string {
  const quote = text[0];
  if (quote === "'") {
    let out = '';
    for (let i = 1; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === "'") {
        if (text[i + 1] === "'") {
          out += "'";
          i += 1;
          continue;
        }
        if (i !== text.length - 1) {
          throw new Error(`Line ${lineNo}: unexpected text after the closing quote.`);
        }
        return out;
      }
      out += ch;
    }
    throw new Error(`Line ${lineNo}: unterminated single-quoted string.`);
  }

  let escaped = false;
  let close = -1;
  for (let i = 1; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '"') {
      close = i;
      break;
    }
  }
  if (close < 0) {
    throw new Error(`Line ${lineNo}: unterminated double-quoted string.`);
  }
  if (close !== text.length - 1) {
    throw new Error(`Line ${lineNo}: unexpected text after the closing quote.`);
  }
  try {
    return JSON.parse(text) as string;
  } catch {
    throw new Error(`Line ${lineNo}: invalid escape sequence in double-quoted string.`);
  }
}

function parseInlineValue(
  rawText: string,
  lineNo: number,
  preserveString = false,
): FrontmatterValue {
  const text = rawText.trim();
  if (!text) return '';
  const first = text[0];

  if (first === '[') {
    const close = findClosingBracket(text, 0, lineNo);
    if (close !== text.length - 1) {
      throw new Error(`Line ${lineNo}: unexpected text after the closing bracket.`);
    }
    const inner = text.slice(1, close).trim();
    if (!inner) return [];
    const parts = splitTopLevel(inner, ',', lineNo);
    return parts.map((part) => {
      if (!part.trim()) {
        throw new Error(`Line ${lineNo}: empty item in inline list.`);
      }
      return parseInlineValue(part, lineNo);
    });
  }

  if (first === '{') {
    const close = findClosingBracket(text, 0, lineNo);
    if (close !== text.length - 1) {
      throw new Error(`Line ${lineNo}: unexpected text after the closing brace.`);
    }
    const inner = text.slice(1, close).trim();
    const obj: { [key: string]: FrontmatterValue } = {};
    if (!inner) return obj;
    for (const part of splitTopLevel(inner, ',', lineNo)) {
      const entry = splitYamlKeyValue(part.trim());
      if (!entry) {
        throw new Error(`Line ${lineNo}: inline object entries need "key: value" pairs.`);
      }
      const key = parseYamlKey(entry.key, lineNo);
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        throw new Error(`Line ${lineNo}: duplicate key "${key}".`);
      }
      obj[key] = entry.rest.trim()
        ? parseInlineValue(entry.rest, lineNo)
        : null;
    }
    return obj;
  }

  if (first === '"' || first === "'") {
    return parseQuotedString(text, lineNo);
  }

  if (preserveString) return text;
  if (/^(?:true|false)$/i.test(text)) return text.toLowerCase() === 'true';
  if (/^(?:null|~)$/i.test(text)) return null;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text) && text !== '-0') {
    const numeric = Number(text);
    if (Number.isFinite(numeric) && Number.isSafeInteger(numeric)) return numeric;
    if (Number.isFinite(numeric) && text.includes('.')) return numeric;
  }
  return text;
}

function parseYamlKey(rawKey: string, lineNo: number): string {
  const trimmed = rawKey.trim();
  if (!trimmed) throw new Error(`Line ${lineNo}: mapping key cannot be empty.`);
  let key = trimmed;
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
    const value = parseInlineValue(trimmed, lineNo);
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`Line ${lineNo}: mapping key must be text.`);
    }
    key = value;
  }
  if (DISALLOWED_KEYS.has(key)) {
    throw new Error(`Line ${lineNo}: key "${key}" is not allowed.`);
  }
  return key;
}

interface BlockParseResult {
  value: FrontmatterValue;
  next: number;
}

function parseYamlSubset(source: string): Frontmatter {
  const lines = prepareYamlLines(source);

  const skip = (from: number): number => {
    let pos = from;
    while (pos < lines.length && !lines[pos].significant) pos += 1;
    return pos;
  };

  const parseBlockScalar = (
    start: number,
    parentIndent: number,
    header: string,
  ): { value: string; next: number } => {
    const collected: Array<{ raw: string; blank: boolean }> = [];
    let pos = start;
    let minIndent = Number.POSITIVE_INFINITY;
    while (pos < lines.length) {
      const raw = lines[pos].raw;
      if (raw.trim() === '') {
        collected.push({ raw, blank: true });
        pos += 1;
        continue;
      }
      const indent = /^[ ]*/.exec(raw)?.[0].length ?? 0;
      if (indent <= parentIndent) break;
      minIndent = Math.min(minIndent, indent);
      collected.push({ raw, blank: false });
      pos += 1;
    }
    if (!Number.isFinite(minIndent)) minIndent = parentIndent + 1;
    const contentLines = collected.map((entry) =>
      entry.blank ? '' : entry.raw.slice(minIndent),
    );

    let text: string;
    if (header[0] === '>') {
      let folded = '';
      let previousWasBlank = true;
      for (const line of contentLines) {
        if (line === '') {
          folded += '\n';
          previousWasBlank = true;
        } else {
          if (!previousWasBlank && !folded.endsWith('\n')) folded += ' ';
          folded += line;
          previousWasBlank = false;
        }
      }
      text = folded;
    } else {
      text = contentLines.join('\n');
    }

    const chomp = header[1];
    if (chomp === '+') {
      text = `${text}\n`;
    } else {
      text = text.replace(/\n+$/g, '');
      if (chomp !== '-' && text.length > 0) text = `${text}\n`;
    }
    return { value: text, next: pos };
  };

  const parseMapping = (start: number, indent: number): BlockParseResult => {
    const obj: { [key: string]: FrontmatterValue } = {};
    let pos = skip(start);

    while (pos < lines.length) {
      pos = skip(pos);
      if (pos >= lines.length) break;
      const line = lines[pos];
      if (line.indent < indent) break;
      if (line.indent > indent) {
        throw new Error(`Line ${line.lineNo}: unexpected indentation in mapping.`);
      }
      if (isSequenceLine(line.content)) break;

      const entry = splitYamlKeyValue(line.content);
      if (!entry) {
        throw new Error(`Line ${line.lineNo}: expected "key: value" in frontmatter.`);
      }
      const key = parseYamlKey(entry.key, line.lineNo);
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        throw new Error(`Line ${line.lineNo}: duplicate key "${key}".`);
      }
      const rest = entry.rest.trim();

      if (/^[|>][+-]?$/.test(rest)) {
        const block = parseBlockScalar(pos + 1, indent, rest);
        obj[key] = block.value;
        pos = block.next;
        continue;
      }

      if (rest === '') {
        const nextPos = skip(pos + 1);
        if (nextPos < lines.length) {
          const next = lines[nextPos];
          if (next.indent > indent) {
            const parsed = isSequenceLine(next.content)
              ? parseSequence(nextPos, next.indent)
              : parseMapping(nextPos, next.indent);
            obj[key] = parsed.value;
            pos = parsed.next;
            continue;
          }
          if (next.indent === indent && isSequenceLine(next.content)) {
            const parsed = parseSequence(nextPos, indent);
            obj[key] = parsed.value;
            pos = parsed.next;
            continue;
          }
        }
        obj[key] = null;
        pos += 1;
        continue;
      }

      obj[key] = parseInlineValue(rest, line.lineNo, key === 'version');
      pos += 1;
    }
    return { value: obj, next: pos };
  };

  const parseSequence = (start: number, indent: number): BlockParseResult => {
    const arr: FrontmatterValue[] = [];
    let pos = skip(start);

    while (pos < lines.length) {
      pos = skip(pos);
      if (pos >= lines.length) break;
      const line = lines[pos];
      if (line.indent < indent) break;
      if (line.indent > indent) {
        throw new Error(`Line ${line.lineNo}: unexpected indentation in list.`);
      }
      if (!isSequenceLine(line.content)) break;

      const after = line.content.slice(1).trimStart();
      if (!after) {
        const nextPos = skip(pos + 1);
        if (nextPos < lines.length && lines[nextPos].indent > indent) {
          const parsed = isSequenceLine(lines[nextPos].content)
            ? parseSequence(nextPos, lines[nextPos].indent)
            : parseMapping(nextPos, lines[nextPos].indent);
          arr.push(parsed.value);
          pos = parsed.next;
        } else {
          arr.push(null);
          pos += 1;
        }
        continue;
      }

      const looksLikeMap =
        !after.startsWith('{') &&
        !after.startsWith('[') &&
        !after.startsWith('"') &&
        !after.startsWith("'") &&
        splitYamlKeyValue(after) !== null;

      if (looksLikeMap) {
        const firstEntry = splitYamlKeyValue(after)!;
        const item: { [key: string]: FrontmatterValue } = {};
        const key = parseYamlKey(firstEntry.key, line.lineNo);
        const rest = firstEntry.rest.trim();
        let nextPos = skip(pos + 1);
        if (rest === '') {
          const childIndent = indent + 2;
          if (nextPos < lines.length && lines[nextPos].indent > childIndent) {
            const nested = isSequenceLine(lines[nextPos].content)
              ? parseSequence(nextPos, lines[nextPos].indent)
              : parseMapping(nextPos, lines[nextPos].indent);
            item[key] = nested.value;
            pos = nested.next;
          } else {
            item[key] = null;
            pos += 1;
          }
        } else {
          item[key] = parseInlineValue(rest, line.lineNo, key === 'version');
          pos += 1;
        }

        nextPos = skip(pos);
        if (nextPos < lines.length && lines[nextPos].indent > indent) {
          const more = parseMapping(nextPos, lines[nextPos].indent);
          if (typeof more.value !== 'object' || more.value === null || Array.isArray(more.value)) {
            throw new Error(`Line ${lines[nextPos].lineNo}: list item mapping is malformed.`);
          }
          for (const [moreKey, moreValue] of Object.entries(more.value)) {
            if (Object.prototype.hasOwnProperty.call(item, moreKey)) {
              throw new Error(`Line ${lines[nextPos].lineNo}: duplicate key "${moreKey}".`);
            }
            item[moreKey] = moreValue;
          }
          pos = more.next;
        }
        arr.push(item);
        continue;
      }

      arr.push(parseInlineValue(after, line.lineNo));
      pos += 1;
    }
    return { value: arr, next: pos };
  };

  let pos = skip(0);
  if (pos >= lines.length) return {};
  if (lines[pos].indent !== 0) {
    throw new Error(`Line ${lines[pos].lineNo}: frontmatter must start at indentation 0.`);
  }
  if (isSequenceLine(lines[pos].content)) {
    throw new Error('Frontmatter must be a YAML mapping, not a list.');
  }
  const parsed = parseMapping(pos, 0);
  pos = skip(parsed.next);
  if (pos < lines.length) {
    throw new Error(`Line ${lines[pos].lineNo}: unexpected content in frontmatter.`);
  }
  if (typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) {
    throw new Error('Frontmatter must be a YAML mapping.');
  }
  return parsed.value;
}

// --- Field extraction ---

function extractFirstHeading(body: string): string {
  const lines = body.split('\n');
  for (const line of lines) {
    const match = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (match && match[1].trim()) return match[1].trim();
  }
  return '';
}

function cleanMarkdownLabel(raw: string): string {
  return raw
    .replace(/[`*_~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .trim();
}

function cleanListItemText(raw: string): string {
  return raw
    .replace(/^\s*\[[ xX]\]\s*/, '')
    .replace(/^\s+|\s+$/g, '')
    .slice(0, MAX_STEP_TEXT);
}

function cleanToolName(raw: string): string {
  return raw
    .replace(/^[`'"\s]+|[`'"\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, MAX_LIST_STRING);
}

function dedupeCaseInsensitive(values: string[], limit: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const cleaned = value.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= limit) break;
  }
  return out;
}

interface TextListRead {
  values: string[];
  warning?: string;
}

function readTextList(value: unknown, splitCommas: boolean): TextListRead {
  if (value === undefined || value === null) return { values: [] };
  if (Array.isArray(value)) {
    const values: string[] = [];
    let ignored = 0;
    for (const item of value) {
      if (typeof item === 'string') {
        values.push(item);
      } else if (typeof item === 'number' || typeof item === 'boolean') {
        values.push(String(item));
      } else {
        ignored += 1;
      }
    }
    return {
      values,
      warning: ignored > 0 ? `${ignored} non-text item(s) were ignored.` : undefined,
    };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return { values: [] };
    if (trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return readTextList(parsed, splitCommas);
        }
      } catch {
        // Fall through to delimiter splitting so malformed JSON-like text is still kept.
      }
    }
    const separators = splitCommas ? /[|;\n,]+/ : /[|;\n]+/;
    return {
      values: trimmed
        .split(separators)
        .map((part) => part.trim())
        .filter(Boolean),
    };
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return { values: [String(value)] };
  }
  return { values: [], warning: 'Expected text or a list of text; the value was ignored.' };
}

export function extractRequiredToolsFromBody(normalizedBody: string): string[] {
  const tools: string[] = [];
  let inToolsSection = false;

  const addItems = (raw: string) => {
    for (const part of raw.split(/[,;|]+/)) {
      const cleaned = cleanToolName(part);
      if (cleaned) tools.push(cleaned);
    }
  };

  for (const rawLine of normalizedBody.split('\n')) {
    const line = rawLine.trim();
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const title = cleanMarkdownLabel(heading[2]).replace(/:$/, '').trim().toLowerCase();
      inToolsSection = /^(?:required\s+)?tools?$/.test(title);
      continue;
    }

    const direct = /^(?:[-*+]\s+)?(?:required\s+tools?|tools?|requires?)\s*:\s*(.+)$/i.exec(line);
    if (direct) {
      addItems(direct[1]);
    }

    if (!inToolsSection) continue;
    const listItem = /^(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line);
    if (listItem) {
      addItems(listItem[1]);
    } else if (line && !line.startsWith('```')) {
      addItems(line);
    }
  }
  return dedupeCaseInsensitive(tools, MAX_TOOLS);
}

export function extractProcedureStepsFromBody(normalizedBody: string): ProcedureStep[] {
  const primary: Array<{ text: string; section: string | null }> = [];
  const numberedFallback: Array<{ text: string; section: string | null }> = [];
  let currentSection: string | null = null;
  let inProcedureSection = false;

  for (const rawLine of normalizedBody.split('\n')) {
    const line = rawLine.trim();
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      currentSection = cleanMarkdownLabel(heading[2]).replace(/:$/, '').trim() || null;
      inProcedureSection = Boolean(
        currentSection &&
          /^(?:procedure|steps?|workflow|instructions?|process|runbook|how\s+to(?:\s+use)?)\b/i.test(
            currentSection,
          ),
      );
      continue;
    }

    const listItem = /^(?:([-*+])|(\d+)[.)])\s+(.+)$/.exec(line);
    if (listItem) {
      const text = cleanListItemText(listItem[3]);
      if (!text) continue;
      const entry = { text, section: currentSection };
      if (inProcedureSection) {
        primary.push(entry);
      } else if (listItem[2]) {
        numberedFallback.push(entry);
      }
      continue;
    }

    const labelledStep = /^\*{0,2}Step\s+\d+\s*[:.)-]\s*(.+?)\*{0,2}$/i.exec(line);
    if (labelledStep) {
      const text = cleanListItemText(labelledStep[1]);
      if (!text) continue;
      const entry = { text, section: currentSection };
      if (inProcedureSection) primary.push(entry);
      else numberedFallback.push(entry);
    }
  }

  const selected = primary.length > 0 ? primary : numberedFallback;
  return selected.slice(0, MAX_STEPS).map((step, index) => ({
    order: index + 1,
    text: step.text,
    section: step.section,
  }));
}

function parseExplicitProcedureSteps(value: unknown): {
  steps: ProcedureStep[];
  warning?: string;
} {
  if (value === undefined || value === null || value === '') return { steps: [] };

  const fromStrings = (
    items: unknown[],
    section: string | null = null,
  ): { steps: ProcedureStep[]; ignored: number } => {
    const steps: ProcedureStep[] = [];
    let ignored = 0;
    items.forEach((item, index) => {
      if (typeof item === 'string' || typeof item === 'number') {
        const text = cleanListItemText(String(item));
        if (text) steps.push({ order: index + 1, text, section });
      } else if (item && typeof item === 'object' && !Array.isArray(item)) {
        const obj = item as Record<string, unknown>;
        if (typeof obj.text === 'string' || typeof obj.text === 'number') {
          const text = cleanListItemText(String(obj.text));
          const order =
            typeof obj.order === 'number' && Number.isFinite(obj.order)
              ? Math.trunc(obj.order)
              : steps.length + 1;
          const itemSection = typeof obj.section === 'string' ? obj.section : section;
          if (text) steps.push({ order, text, section: itemSection });
        } else {
          ignored += 1;
        }
      } else {
        ignored += 1;
      }
    });
    return { steps, ignored };
  };

  if (Array.isArray(value)) {
    const parsed = fromStrings(value);
    return {
      steps: parsed.steps.slice(0, MAX_STEPS),
      warning: parsed.ignored > 0 ? `${parsed.ignored} step(s) were ignored because they had no text.` : undefined,
    };
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return { steps: [] };
    if (trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          const list = fromStrings(parsed);
          return {
            steps: list.steps.slice(0, MAX_STEPS),
            warning:
              list.ignored > 0
                ? `${list.ignored} step(s) were ignored because they had no text.`
                : undefined,
          };
        }
      } catch {
        // Fall through to line parsing.
      }
    }

    const segments = /[\n|]/.test(trimmed) ? trimmed.split(/[\n|]+/) : trimmed.split(/;/);
    const steps: ProcedureStep[] = [];
    for (const segment of segments) {
      const line = segment.trim();
      if (!line) continue;
      const withoutMarker = line.replace(/^(?:[-*+]|\d+[.)])\s+/, '');
      const text = cleanListItemText(withoutMarker);
      if (text) steps.push({ order: steps.length + 1, text, section: null });
      if (steps.length >= MAX_STEPS) break;
    }
    return { steps };
  }

  return { steps: [], warning: 'Expected a list of steps; the value was ignored.' };
}

interface BuildSkillInput {
  inputKind: ParsedSkill['input_kind'];
  frontmatter: Frontmatter;
  nameValue: unknown;
  descriptionValue: unknown;
  versionValue: unknown;
  triggersValue: unknown;
  tagsValue: unknown;
  toolsValue: unknown;
  stepsValue: unknown;
  body: string;
  rawSource: string;
  sourcePath: string;
  sourceRevision: string | null;
  initialProblems: ReviewReasonEntry[];
}

function buildParsedSkill(input: BuildSkillInput): ParsedSkill {
  const notes: string[] = [];
  const reasons: ReviewReasonEntry[] = [];

  const addIssue = (reason: ReviewReason, details: string) => {
    notes.push(details);
    reasons.push({ reason, details });
  };

  for (const problem of input.initialProblems) {
    notes.push(problem.details);
    reasons.push(problem);
  }

  // Name
  let name = '';
  const rawNameText = typeof input.nameValue === 'string' ? input.nameValue.trim() : '';
  if (rawNameText) {
    name = rawNameText;
  } else {
    const heading = extractFirstHeading(input.body.replace(/\r\n?/g, '\n'));
    if (heading) {
      name = heading;
      addIssue(
        'missing_name',
        'Frontmatter field "name" is missing or not text; the first Markdown heading was used as the name.',
      );
    } else {
      addIssue(
        'missing_name',
        'Missing required field "name". Add a non-empty name to the frontmatter (or spreadsheet "name" column).',
      );
    }
  }

  // Description
  let description = '';
  if (input.descriptionValue !== undefined && input.descriptionValue !== null) {
    if (typeof input.descriptionValue === 'string') {
      description = input.descriptionValue.trim();
    } else if (
      typeof input.descriptionValue === 'number' ||
      typeof input.descriptionValue === 'boolean'
    ) {
      description = String(input.descriptionValue);
    } else {
      addIssue('invalid_field', 'Field "description" must be plain text; the value was ignored.');
    }
  }

  // Version
  let version: string | null = null;
  if (input.versionValue !== undefined && input.versionValue !== null) {
    if (
      typeof input.versionValue === 'string' ||
      typeof input.versionValue === 'number' ||
      typeof input.versionValue === 'boolean'
    ) {
      const text = String(input.versionValue).trim();
      version = text || null;
    } else {
      addIssue('invalid_field', 'Field "version" must be text; the value was ignored.');
    }
  }

  const parseList = (field: string, value: unknown, splitCommas: boolean): string[] => {
    const result = readTextList(value, splitCommas);
    if (result.warning) {
      addIssue('invalid_field', `Field "${field}": ${result.warning}`);
    }
    return result.values;
  };

  const triggers = dedupeCaseInsensitive(
    parseList('triggers', input.triggersValue, false).map((item) =>
      item.replace(/\s+/g, ' ').trim(),
    ),
    MAX_TRIGGERS,
  );

  const capability_tags = Array.from(
    new Set(
      parseList('capability_tags', input.tagsValue, true)
        .map(normalizeCapabilityTag)
        .filter(Boolean),
    ),
  ).slice(0, MAX_TAGS);

  const frontmatterTools = parseList('required_tools', input.toolsValue, true)
    .map(cleanToolName)
    .filter(Boolean);

  const normalized_body = normalizeInstructionBody(input.body);
  if (!normalized_body) {
    addIssue(
      'missing_body',
      'Missing required instruction body. Add Markdown content below the frontmatter (or spreadsheet "body" column).',
    );
  }

  const bodyTools = extractRequiredToolsFromBody(normalized_body);
  const required_tools = dedupeCaseInsensitive([...frontmatterTools, ...bodyTools], MAX_TOOLS);

  const explicitSteps = parseExplicitProcedureSteps(input.stepsValue);
  if (explicitSteps.warning) {
    addIssue('invalid_field', `Field "procedure_steps": ${explicitSteps.warning}`);
  }
  const procedure_steps =
    explicitSteps.steps.length > 0
      ? explicitSteps.steps
      : extractProcedureStepsFromBody(normalized_body);

  const uniqueReasons: ReviewReasonEntry[] = [];
  const seenReasons = new Set<string>();
  for (const reason of reasons) {
    const key = `${reason.reason}\u0000${reason.details}`;
    if (seenReasons.has(key)) continue;
    seenReasons.add(key);
    uniqueReasons.push(reason);
  }

  const validation_status: ValidationStatus =
    !name || !normalized_body
      ? 'invalid'
      : uniqueReasons.length > 0
        ? 'partial'
        : 'valid';

  return {
    input_kind: input.inputKind,
    name,
    description,
    version,
    triggers,
    capability_tags,
    frontmatter: input.frontmatter,
    normalized_body,
    required_tools,
    procedure_steps,
    source_path: input.sourcePath,
    source_revision: input.sourceRevision,
    validation_status,
    validation_notes: notes,
    review_reasons: uniqueReasons,
    raw_source: input.rawSource,
  };
}

export interface ParseSkillOptions {
  sourcePath?: string;
  sourceRevision?: string | null;
}

export function parseSkillFile(content: string, options: ParseSkillOptions = {}): ParsedSkill {
  const rawSource = content;
  const sourcePath = (options.sourcePath ?? '').trim();
  const sourceRevision = options.sourceRevision?.trim() || null;
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');

  const initialProblems: ReviewReasonEntry[] = [];
  let frontmatter: Frontmatter = {};
  let body = text;

  if (lines[0]?.trim() === '---') {
    let closingIndex = -1;
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i].trim() === '---' || lines[i].trim() === '...') {
        closingIndex = i;
        break;
      }
    }
    if (closingIndex < 0) {
      const rawFrontmatter = lines.slice(1).join('\n');
      frontmatter = {
        __parse_error: 'Unterminated YAML frontmatter: missing closing "---" delimiter.',
        __raw_frontmatter: rawFrontmatter,
      };
      initialProblems.push({
        reason: 'frontmatter_parse_error',
        details:
          'Malformed frontmatter: the opening "---" has no closing "---" delimiter. Add the closing delimiter and re-import. The raw frontmatter was kept in the artifact.',
      });
      body = '';
    } else {
      const fmRaw = lines.slice(1, closingIndex).join('\n');
      body = lines.slice(closingIndex + 1).join('\n');
      try {
        frontmatter = parseYamlSubset(fmRaw);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'unknown YAML error';
        frontmatter = {
          __parse_error: message,
          __raw_frontmatter: fmRaw,
        };
        initialProblems.push({
          reason: 'frontmatter_parse_error',
          details: `Malformed YAML frontmatter: ${message} Fix the YAML syntax and re-import. The raw frontmatter was kept in the artifact.`,
        });
      }
    }
  } else {
    initialProblems.push({
      reason: 'missing_frontmatter',
      details:
        'No YAML frontmatter found. Add a frontmatter block that starts and ends with "---" and includes a "name".',
    });
  }

  const tagsValue =
    frontmatter.capability_tags ?? frontmatter.capabilities ?? frontmatter.tags;
  const toolsValue =
    frontmatter.required_tools ?? frontmatter['required-tools'] ?? frontmatter.tools;
  const stepsValue =
    frontmatter.procedure_steps ?? frontmatter.steps ?? frontmatter.procedure;
  const revision =
    frontmatter.source_revision !== undefined && frontmatter.source_revision !== null
      ? String(frontmatter.source_revision).trim() || sourceRevision
      : sourceRevision;

  return buildParsedSkill({
    inputKind: 'skill_file',
    frontmatter,
    nameValue: frontmatter.name,
    descriptionValue: frontmatter.description,
    versionValue: frontmatter.version,
    triggersValue: frontmatter.triggers,
    tagsValue,
    toolsValue,
    stepsValue,
    body,
    rawSource,
    sourcePath,
    sourceRevision: revision,
    initialProblems,
  });
}

// --- CSV spreadsheet parsing ---

export function parseCsvText(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  const pushRow = () => {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) {
      rows.push(row);
    }
    row = [];
    field = '';
    fieldStarted = false;
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && !fieldStarted && field === '') {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      fieldStarted = false;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      pushRow();
      continue;
    }
    field += ch;
    fieldStarted = true;
  }

  if (inQuotes) {
    throw new Error('Unclosed quoted field. Check for a missing closing quote.');
  }
  if (field !== '' || row.length > 0) {
    pushRow();
  }
  return rows;
}

const CSV_HEADER_ALIASES: Record<string, string> = {
  name: 'name',
  skill_name: 'name',
  skill: 'name',
  description: 'description',
  desc: 'description',
  version: 'version',
  triggers: 'triggers',
  trigger: 'triggers',
  capability_tags: 'capability_tags',
  capability_tag: 'capability_tags',
  capabilities: 'capability_tags',
  capabilities_tags: 'capability_tags',
  tags: 'capability_tags',
  required_tools: 'required_tools',
  required_tool: 'required_tools',
  tools: 'required_tools',
  procedure_steps: 'procedure_steps',
  procedure: 'procedure_steps',
  steps: 'procedure_steps',
  body: 'body',
  instructions: 'body',
  content: 'body',
  source_path: 'source_path',
  path: 'source_path',
  file_path: 'source_path',
  source_revision: 'source_revision',
  revision: 'source_revision',
};

const CSV_KNOWN_COLUMNS = new Set([
  'name',
  'description',
  'version',
  'triggers',
  'capability_tags',
  'required_tools',
  'procedure_steps',
  'body',
  'source_path',
  'source_revision',
]);

function normalizeCsvHeader(raw: string): string {
  return raw
    .trim()
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export interface SpreadsheetParseResult {
  skills: ParsedSkill[];
  fatalError: { reason: 'spreadsheet_parse_error' | 'empty_spreadsheet'; details: string } | null;
}

export function parseSkillSpreadsheetCsv(
  csvText: string,
  options: ParseSkillOptions = {},
): SpreadsheetParseResult {
  const filePath = (options.sourcePath ?? '').trim();
  const fileRevision = options.sourceRevision?.trim() || null;
  const pathLabel = filePath || '(missing path)';

  let rows: string[][];
  try {
    rows = parseCsvText(csvText);
  } catch (err) {
    return {
      skills: [],
      fatalError: {
        reason: 'spreadsheet_parse_error',
        details: `Spreadsheet "${pathLabel}" could not be parsed: ${
          err instanceof Error ? err.message : 'unknown CSV error'
        }`,
      },
    };
  }

  if (rows.length === 0) {
    return {
      skills: [],
      fatalError: {
        reason: 'empty_spreadsheet',
        details: `Spreadsheet "${pathLabel}" is empty. Add a header row and at least one data row.`,
      },
    };
  }

  const headerRow = rows[0];
  const mappedHeaders: string[] = [];
  const seenHeaders = new Set<string>();
  for (let i = 0; i < headerRow.length; i += 1) {
    const normalized = normalizeCsvHeader(headerRow[i]);
    const alias = Object.prototype.hasOwnProperty.call(CSV_HEADER_ALIASES, normalized)
      ? CSV_HEADER_ALIASES[normalized]
      : undefined;
    const canonical = alias ?? normalized;
    const key = canonical || `column_${i + 1}`;
    if (DISALLOWED_KEYS.has(key)) {
      return {
        skills: [],
        fatalError: {
          reason: 'spreadsheet_parse_error',
          details: `Spreadsheet "${pathLabel}" has a disallowed column name "${key}". Rename the column and retry.`,
        },
      };
    }
    if (seenHeaders.has(key)) {
      return {
        skills: [],
        fatalError: {
          reason: 'spreadsheet_parse_error',
          details: `Spreadsheet "${pathLabel}" has duplicate column "${key}". Keep one column per field.`,
        },
      };
    }
    seenHeaders.add(key);
    mappedHeaders.push(key);
  }

  if (rows.length < 2) {
    return {
      skills: [],
      fatalError: {
        reason: 'empty_spreadsheet',
        details: `Spreadsheet "${pathLabel}" has a header row but no data rows. Add at least one skill row.`,
      },
    };
  }
  if (rows.length - 1 > MAX_SPREADSHEET_ROWS) {
    return {
      skills: [],
      fatalError: {
        reason: 'spreadsheet_parse_error',
        details: `Spreadsheet "${pathLabel}" has ${rows.length - 1} data rows; the MVP limit is ${MAX_SPREADSHEET_ROWS} rows per file. Split the spreadsheet and import each part.`,
      },
    };
  }

  const skills: ParsedSkill[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const cells = rows[r];
    const rowNumber = r + 1;
    const rawValues: Record<string, string> = {};
    for (let c = 0; c < mappedHeaders.length; c += 1) {
      const header = mappedHeaders[c];
      if (header) rawValues[header] = cells[c] ?? '';
    }

    const extraProblems: ReviewReasonEntry[] = [];
    if (cells.length > mappedHeaders.length) {
      extraProblems.push({
        reason: 'invalid_field',
        details: `Spreadsheet row ${rowNumber} has ${cells.length} columns but the header has ${mappedHeaders.length}; extra cells were ignored.`,
      });
    }

    const rowPathRaw = (rawValues.source_path ?? '').trim();
    const sourcePath = rowPathRaw || `${pathLabel}#row=${rowNumber}`;
    const sourceRevision = (rawValues.source_revision ?? '').trim() || fileRevision;

    const body = rawValues.body ?? '';
    const parsed = buildParsedSkill({
      inputKind: 'spreadsheet_row',
      frontmatter: {},
      nameValue: rawValues.name ?? '',
      descriptionValue: rawValues.description ?? '',
      versionValue: (rawValues.version ?? '').trim() || undefined,
      triggersValue: rawValues.triggers ?? '',
      tagsValue: rawValues.capability_tags ?? '',
      toolsValue: rawValues.required_tools ?? '',
      stepsValue: rawValues.procedure_steps ?? '',
      body,
      rawSource: JSON.stringify({
        file: filePath || null,
        row: rowNumber,
        columns: rawValues,
      }),
      sourcePath,
      sourceRevision,
      initialProblems: extraProblems,
    });

    // Preserve unknown spreadsheet columns in frontmatter, alongside typed known metadata.
    const frontmatter: Frontmatter = {};
    if (parsed.name) frontmatter.name = parsed.name;
    if (parsed.description) frontmatter.description = parsed.description;
    if (parsed.version !== null) frontmatter.version = parsed.version;
    if (parsed.triggers.length > 0) frontmatter.triggers = parsed.triggers;
    if (parsed.capability_tags.length > 0) frontmatter.capability_tags = parsed.capability_tags;
    if (parsed.required_tools.length > 0) frontmatter.required_tools = parsed.required_tools;
    for (const [header, value] of Object.entries(rawValues)) {
      if (CSV_KNOWN_COLUMNS.has(header)) continue;
      if (value !== '') frontmatter[header] = value;
    }
    parsed.frontmatter = frontmatter;

    if (!rowPathRaw) {
      const details = `Spreadsheet row ${rowNumber} has no source_path. Add a source_path value so the skill keeps its provenance.`;
      parsed.review_reasons.push({ reason: 'missing_provenance', details });
      parsed.validation_notes.push(details);
      if (parsed.validation_status === 'valid') parsed.validation_status = 'partial';
    }

    skills.push(parsed);
  }

  return { skills, fatalError: null };
}
