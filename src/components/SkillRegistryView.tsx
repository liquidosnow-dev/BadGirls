import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import type {
  RegistryStatus,
  ReviewQueueEntry,
  SkillRecord,
  SkillSource,
  ValidationStatus,
} from '../domain/skillRegistry';

interface SkillFilters {
  name: string;
  trigger: string;
  capabilityTag: string;
  sourceId: string;
  sourcePath: string;
  version: string;
  validationStatus: '' | ValidationStatus;
  status: '' | RegistryStatus;
}

const EMPTY_FILTERS: SkillFilters = {
  name: '',
  trigger: '',
  capabilityTag: '',
  sourceId: '',
  sourcePath: '',
  version: '',
  validationStatus: '',
  status: '',
};

interface QueryResponse {
  total: number;
  limit: number;
  offset: number;
  records: SkillRecord[];
}

interface IngestResponse {
  source: SkillSource;
  summary: {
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
  };
  items: Array<{
    source_path: string;
    action: string;
    artifact_created: boolean;
    duplicate_skipped: boolean;
    record: SkillRecord;
  }>;
  review_entries: ReviewQueueEntry[];
  errors: Array<{ source_path: string; reason: string; details: string }>;
}

function buildFilterParams(filters: SkillFilters): URLSearchParams {
  const params = new URLSearchParams();
  const entries: Array<[string, string]> = [
    ['name', filters.name],
    ['trigger', filters.trigger],
    ['capabilityTag', filters.capabilityTag],
    ['sourceId', filters.sourceId],
    ['sourcePath', filters.sourcePath],
    ['version', filters.version],
    ['validationStatus', filters.validationStatus],
    ['status', filters.status],
  ];
  for (const [key, value] of entries) {
    if (value.trim()) params.set(key, value.trim());
  }
  return params;
}

async function readJson<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as { error?: unknown };
  if (!response.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : `Request failed (${response.status}).`,
    );
  }
  return data as T;
}

function statusBadgeClass(status: RegistryStatus): string {
  if (status === 'active') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (status === 'needs_review') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

function validationBadgeClass(status: ValidationStatus | null): string {
  if (status === 'valid') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (status === 'partial') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-red-50 text-red-800 border-red-200';
}

function shortDigest(digest: string | null): string {
  if (!digest) return 'no artifact';
  return `${digest.slice(0, 12)}…`;
}

export function SkillRegistryView() {
  const [draftFilters, setDraftFilters] = useState<SkillFilters>({ ...EMPTY_FILTERS });
  const [appliedFilters, setAppliedFilters] = useState<SkillFilters>({ ...EMPTY_FILTERS });
  const [records, setRecords] = useState<SkillRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [sources, setSources] = useState<SkillSource[]>([]);
  const [reviewEntries, setReviewEntries] = useState<ReviewQueueEntry[]>([]);
  const [reviewTotal, setReviewTotal] = useState(0);
  const [sideError, setSideError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [targetSourceId, setTargetSourceId] = useState('');
  const [importSourceType, setImportSourceType] = useState<'local_file' | 'spreadsheet'>(
    'local_file',
  );
  const [displayName, setDisplayName] = useState('');
  const [locator, setLocator] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [ingestResult, setIngestResult] = useState<IngestResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeImportSource = useMemo(
    () => sources.find((source) => source.source_id === targetSourceId) ?? null,
    [sources, targetSourceId],
  );
  const effectiveImportType = activeImportSource?.source_type ?? importSourceType;

  useEffect(() => {
    const controller = new AbortController();
    const params = buildFilterParams(appliedFilters);
    setRecordsLoading(true);
    setRecordsError(null);
    fetch(`/api/skills?${params.toString()}`, { signal: controller.signal })
      .then((response) => readJson<QueryResponse>(response))
      .then((data) => {
        setRecords(data.records);
        setTotal(data.total);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setRecordsError(error instanceof Error ? error.message : 'Unable to load skill records.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setRecordsLoading(false);
      });
    return () => controller.abort();
  }, [appliedFilters, refreshTick]);

  useEffect(() => {
    const controller = new AbortController();
    setSideError(null);
    Promise.all([
      fetch('/api/skills/sources', { signal: controller.signal }).then((response) =>
        readJson<{ sources: SkillSource[] }>(response),
      ),
      fetch('/api/skills/review', { signal: controller.signal }).then((response) =>
        readJson<{ total: number; entries: ReviewQueueEntry[] }>(response),
      ),
    ])
      .then(([sourceData, reviewData]) => {
        setSources(sourceData.sources);
        setReviewEntries(reviewData.entries);
        setReviewTotal(reviewData.total);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setSideError(error instanceof Error ? error.message : 'Unable to load registry details.');
      });
    return () => controller.abort();
  }, [refreshTick]);

  const exportBaseQuery = useMemo(() => {
    const params = buildFilterParams(appliedFilters);
    return params.toString();
  }, [appliedFilters]);

  function exportHref(format: 'csv' | 'json'): string {
    const params = new URLSearchParams(exportBaseQuery);
    params.set('format', format);
    return `/api/skills/export?${params.toString()}`;
  }

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedFilters({ ...draftFilters });
  }

  function handleClearFilters() {
    setDraftFilters({ ...EMPTY_FILTERS });
    setAppliedFilters({ ...EMPTY_FILTERS });
  }

  async function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setImportError(null);
    setIngestResult(null);

    const files = Array.from(fileInputRef.current?.files ?? []);
    if (files.length === 0) {
      setImportError('Choose at least one skill file or CSV spreadsheet.');
      return;
    }
    if (files.length > 200) {
      setImportError('Import 200 files or fewer at a time.');
      return;
    }
    const tooLarge = files.find((file) => file.size > 512 * 1024);
    if (tooLarge) {
      setImportError(`File "${tooLarge.name}" is larger than 512 KB.`);
      return;
    }
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > 5 * 1024 * 1024) {
      setImportError('The total upload must be 5 MB or smaller.');
      return;
    }
    if (!targetSourceId) {
      if (!displayName.trim()) {
        setImportError('Enter a display name for the new source.');
        return;
      }
      if (!locator.trim()) {
        setImportError('Enter a locator for the new source (for example, the folder you selected).');
        return;
      }
    }

    setImporting(true);
    try {
      const items = await Promise.all(
        files.map(async (file) => ({
          path: file.name,
          content: await file.text(),
          revision: Number.isFinite(file.lastModified)
            ? new Date(file.lastModified).toISOString()
            : null,
        })),
      );
      const source = targetSourceId
        ? { sourceId: targetSourceId }
        : {
            sourceType: importSourceType,
            displayName: displayName.trim(),
            locator: locator.trim(),
          };
      const response = await fetch('/api/skills/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, items }),
      });
      const data = await readJson<IngestResponse>(response);
      setIngestResult(data);
      setTargetSourceId(data.source.source_id);
      setRefreshTick((tick) => tick + 1);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div className="max-w-3xl space-y-2">
          <div className="text-xs font-medium text-slate-500">
            Skill Intelligence Database · MVP Registry
          </div>
          <h1 className="font-display text-3xl lg:text-4xl font-bold tracking-tight text-slate-900">
            Skill Registry
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Ingest user-authorized skill files and CSV spreadsheets. Skill text is parsed and
            stored as data only. It is never executed, and ingestion never follows links.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRefreshTick((tick) => tick + 1)}
          className="inline-flex items-center gap-2 self-start lg:self-auto px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </section>

      {/* Import panel */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-blue-50 text-blue-700">
            <Upload className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Import authorized skills
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Markdown files use YAML frontmatter (<code className="font-mono">name</code>,{' '}
              <code className="font-mono">description</code>,{' '}
              <code className="font-mono">triggers</code>,{' '}
              <code className="font-mono">version</code>). Spreadsheet uploads are UTF-8 CSV.
            </p>
          </div>
        </div>

        <form onSubmit={handleImport} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="skill-import-target" className="block text-xs font-semibold text-slate-700">
                Import target
              </label>
              <select
                id="skill-import-target"
                value={targetSourceId}
                onChange={(event) => setTargetSourceId(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              >
                <option value="">New source</option>
                {sources.map((source) => (
                  <option key={source.source_id} value={source.source_id}>
                    {source.display_name} ({source.source_type})
                  </option>
                ))}
              </select>
            </div>

            {targetSourceId ? (
              <div className="space-y-1.5 md:col-span-2">
                <div className="text-xs font-semibold text-slate-700">Selected source</div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <span className="font-medium">{activeImportSource?.display_name}</span>
                  {activeImportSource ? ` · ${activeImportSource.source_type}` : ''} ·{' '}
                  {activeImportSource?.enabled ? 'enabled' : 'disabled'}
                  <div className="font-mono text-[11px] text-slate-500 truncate">
                    {activeImportSource?.locator}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="skill-import-type" className="block text-xs font-semibold text-slate-700">
                    Source type
                  </label>
                  <select
                    id="skill-import-type"
                    value={importSourceType}
                    onChange={(event) =>
                      setImportSourceType(
                        event.target.value === 'spreadsheet' ? 'spreadsheet' : 'local_file',
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
                  >
                    <option value="local_file">Skill files (Markdown)</option>
                    <option value="spreadsheet">Spreadsheet (CSV)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="skill-import-locator" className="block text-xs font-semibold text-slate-700">
                    Locator
                  </label>
                  <input
                    id="skill-import-locator"
                    value={locator}
                    onChange={(event) => setLocator(event.target.value)}
                    placeholder="folder/name or user-upload://batch"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
                  />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <label htmlFor="skill-import-name" className="block text-xs font-semibold text-slate-700">
                    Display name
                  </label>
                  <input
                    id="skill-import-name"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    placeholder="Team skill library"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
                  />
                </div>
              </>
            )}

            <div className="space-y-1.5 md:col-span-3">
              <label htmlFor="skill-import-files" className="block text-xs font-semibold text-slate-700">
                Authorized files
              </label>
              <input
                ref={fileInputRef}
                id="skill-import-files"
                type="file"
                multiple
                accept={effectiveImportType === 'spreadsheet' ? '.csv,text/csv' : '.md,.markdown,text/markdown,text/plain'}
                className="block w-full text-xs text-slate-700 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-900 file:text-white hover:file:bg-slate-800"
              />
              <p className="text-[11px] text-slate-500">
                Read-only. Files stay in your browser until you submit this form. Maximum 200 files,
                512 KB each, 5 MB total.
              </p>
            </div>
          </div>

          {importError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{importError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={importing}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60"
            >
              {effectiveImportType === 'spreadsheet' ? (
                <FileSpreadsheet className="w-4 h-4" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              {importing ? 'Importing…' : 'Ingest files'}
            </button>
            <span className="text-[11px] text-slate-500">
              Unchanged content is deduplicated by SHA-256 of the normalized body.
            </span>
          </div>
        </form>

        {ingestResult && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Import summary
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
              <span>Skills processed: {ingestResult.summary.skills_processed}</span>
              <span>Created: {ingestResult.summary.created_skills}</span>
              <span>Updated: {ingestResult.summary.updated_skills}</span>
              <span>Artifacts created: {ingestResult.summary.artifacts_created}</span>
              <span>Duplicates skipped: {ingestResult.summary.duplicates_skipped}</span>
              <span>Valid: {ingestResult.summary.valid}</span>
              <span>Partial: {ingestResult.summary.partial}</span>
              <span>Invalid: {ingestResult.summary.invalid}</span>
              <span>Review entries: {ingestResult.summary.review_entries}</span>
              <span>Parse errors: {ingestResult.summary.parse_errors}</span>
            </div>
            {ingestResult.errors.length > 0 && (
              <ul className="space-y-1 text-xs text-red-800">
                {ingestResult.errors.map((error, index) => (
                  <li key={`${error.source_path}-${index}`}>
                    <span className="font-mono">{error.source_path}</span>: {error.details}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Filters */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-600" />
          <h2 className="font-display text-lg font-semibold text-slate-900">Search registry</h2>
        </div>
        <form onSubmit={handleApplyFilters} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label htmlFor="skill-filter-name" className="block text-xs font-semibold text-slate-700">
                Skill name (partial)
              </label>
              <input
                id="skill-filter-name"
                value={draftFilters.name}
                onChange={(event) => setDraftFilters((prev) => ({ ...prev, name: event.target.value }))}
                placeholder="release notes"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="skill-filter-trigger" className="block text-xs font-semibold text-slate-700">
                Trigger phrase
              </label>
              <input
                id="skill-filter-trigger"
                value={draftFilters.trigger}
                onChange={(event) => setDraftFilters((prev) => ({ ...prev, trigger: event.target.value }))}
                placeholder="draft changelog"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="skill-filter-tag" className="block text-xs font-semibold text-slate-700">
                Capability tag
              </label>
              <input
                id="skill-filter-tag"
                value={draftFilters.capabilityTag}
                onChange={(event) => setDraftFilters((prev) => ({ ...prev, capabilityTag: event.target.value }))}
                placeholder="documentation"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="skill-filter-source" className="block text-xs font-semibold text-slate-700">
                Source
              </label>
              <select
                id="skill-filter-source"
                value={draftFilters.sourceId}
                onChange={(event) => setDraftFilters((prev) => ({ ...prev, sourceId: event.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              >
                <option value="">All sources</option>
                {sources.map((source) => (
                  <option key={source.source_id} value={source.source_id}>
                    {source.display_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="skill-filter-path" className="block text-xs font-semibold text-slate-700">
                Source path
              </label>
              <input
                id="skill-filter-path"
                value={draftFilters.sourcePath}
                onChange={(event) => setDraftFilters((prev) => ({ ...prev, sourcePath: event.target.value }))}
                placeholder="skills/release"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="skill-filter-version" className="block text-xs font-semibold text-slate-700">
                Version (exact)
              </label>
              <input
                id="skill-filter-version"
                value={draftFilters.version}
                onChange={(event) => setDraftFilters((prev) => ({ ...prev, version: event.target.value }))}
                placeholder="1.0.0"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="skill-filter-validation" className="block text-xs font-semibold text-slate-700">
                Validation status
              </label>
              <select
                id="skill-filter-validation"
                value={draftFilters.validationStatus}
                onChange={(event) =>
                  setDraftFilters((prev) => ({
                    ...prev,
                    validationStatus: event.target.value as SkillFilters['validationStatus'],
                  }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              >
                <option value="">Any validation</option>
                <option value="valid">valid</option>
                <option value="partial">partial</option>
                <option value="invalid">invalid</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="skill-filter-registry" className="block text-xs font-semibold text-slate-700">
                Registry status
              </label>
              <select
                id="skill-filter-registry"
                value={draftFilters.status}
                onChange={(event) =>
                  setDraftFilters((prev) => ({
                    ...prev,
                    status: event.target.value as SkillFilters['status'],
                  }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-2 focus:outline-blue-600"
              >
                <option value="">Any status</option>
                <option value="active">active</option>
                <option value="needs_review">needs_review</option>
                <option value="archived">archived</option>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700"
            >
              <Search className="w-4 h-4" />
              Apply filters
            </button>
            <button
              type="button"
              onClick={handleClearFilters}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Clear
            </button>
          </div>
        </form>
      </section>

      {/* Records */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900">Registry records</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {recordsLoading ? 'Loading…' : `${total} record${total === 1 ? '' : 's'} matched`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={exportHref('csv')}
              download="skill-registry-export.csv"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </a>
            <a
              href={exportHref('json')}
              download="skill-registry-export.json"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </a>
          </div>
        </div>

        {recordsError && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{recordsError}</span>
          </div>
        )}

        {!recordsLoading && !recordsError && records.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <BookOpen className="w-6 h-6 mx-auto text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-800">No skills match these filters.</p>
            <p className="text-xs text-slate-500 mt-1">
              Import a skill file or spreadsheet, or clear the filters.
            </p>
          </div>
        )}

        <div className="space-y-3">
          {records.map((record) => (
            <article key={record.skill_id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <h3 className="font-display text-lg font-semibold text-slate-900 break-words">
                    {record.name || '(missing name)'}
                  </h3>
                  {record.description && (
                    <p className="text-sm text-slate-600 leading-relaxed">{record.description}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(record.status)}`}
                  >
                    {record.status}
                  </span>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${validationBadgeClass(record.validation_status)}`}
                  >
                    {record.validation_status ?? 'no validation'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">Source</div>
                  <div className="font-medium text-slate-800 break-words">
                    {record.source.display_name}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 break-all">
                    {record.source.source_path}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Version / revision</div>
                  <div className="font-mono text-[11px] text-slate-700 break-all">
                    {record.version ?? 'no version'}
                    {record.source.source_revision ? ` · ${record.source.source_revision}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Current artifact digest</div>
                  <div
                    className="font-mono text-[11px] text-slate-700"
                    title={record.content_sha256 ?? 'No artifact digest'}
                  >
                    {shortDigest(record.content_sha256)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Skill ID</div>
                  <div className="font-mono text-[11px] text-slate-700 break-all">
                    {record.skill_id}
                  </div>
                </div>
              </div>

              {(record.triggers.length > 0 || record.capability_tags.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {record.triggers.map((trigger) => (
                    <span
                      key={`trigger-${trigger}`}
                      className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-[11px] text-slate-700"
                    >
                      trigger: {trigger}
                    </span>
                  ))}
                  {record.capability_tags.map((tag) => (
                    <span
                      key={`tag-${tag}`}
                      className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 text-[11px] text-blue-800"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {record.validation_notes.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {record.validation_notes.map((note, index) => (
                    <li key={`${record.skill_id}-note-${index}`} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="text-[11px] text-slate-500">
                Tools: {record.required_tools.length > 0 ? record.required_tools.join(', ') : 'none detected'} ·
                Steps: {record.procedure_steps.length} · Updated {record.updated_at}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Review queue */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">Review queue</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ambiguous names, missing provenance, and parse problems stay here. Nothing is
              discarded.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-600">{reviewTotal} open</span>
        </div>
        {sideError && (
          <div role="alert" className="text-xs text-red-800">
            {sideError}
          </div>
        )}
        {reviewEntries.length === 0 ? (
          <p className="text-xs text-slate-500">No open review items.</p>
        ) : (
          <ul className="space-y-2">
            {reviewEntries.slice(0, 25).map((entry) => (
              <li key={entry.review_id} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-amber-900">
                  <span className="font-mono font-semibold">{entry.reason}</span>
                  {entry.source_path && (
                    <span className="font-mono text-[11px] text-amber-800 break-all">
                      {entry.source_path}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-amber-900 leading-relaxed">{entry.details}</p>
              </li>
            ))}
          </ul>
        )}
        {reviewTotal > 25 && (
          <p className="text-[11px] text-slate-500">
            Showing the first 25 of {reviewTotal} open entries.
          </p>
        )}
      </section>
    </div>
  );
}
