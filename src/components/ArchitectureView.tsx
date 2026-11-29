import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  FileCode2,
  Layers,
  Search,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import {
  type CaseEntity,
  FFCA_PACKAGES,
  REFERENCE_ARTIFACTS,
  SQLITE_TABLES,
} from '../domain/blueprintData';
import { geminiBridge, type TeardownResponsePayload } from '../domain/geminiBridgeClient';
import { validateStoryGraph } from '../domain/storyEngine';

interface ArchitectureViewProps {
  activeCase: CaseEntity;
  onOpenStoryEngine: () => void;
}

const LAYER_FILTERS = [
  'All',
  'Domain',
  'Data',
  'Presentation',
  'UI Widget',
  'Security',
  'Test Suite',
] as const;

export function ArchitectureView({
  activeCase,
  onOpenStoryEngine,
}: ArchitectureViewProps) {
  const [selectedPkgId, setSelectedPkgId] = useState<string>(FFCA_PACKAGES[0].id);
  const [artifactQuery, setArtifactQuery] = useState('');
  const [layerFilter, setLayerFilter] = useState<(typeof LAYER_FILTERS)[number]>('All');

  const [graphJson, setGraphJson] = useState<string>(() =>
    JSON.stringify(activeCase, null, 2),
  );
  const [lastSyncedCaseId, setLastSyncedCaseId] = useState(activeCase.id);
  if (activeCase.id !== lastSyncedCaseId) {
    setLastSyncedCaseId(activeCase.id);
    setGraphJson(JSON.stringify(activeCase, null, 2));
  }

  const [auditResult, setAuditResult] = useState<{
    text: string;
    model: string;
    thinkingLevel: string;
    elapsedMs: number;
  } | null>(null);
  const [auditLoading, setAuditLoading] = useState<'deep' | 'fast' | 'teardown' | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [teardownResult, setTeardownResult] = useState<TeardownResponsePayload | null>(null);

  const selectedPkg = useMemo(
    () => FFCA_PACKAGES.find((p) => p.id === selectedPkgId) ?? FFCA_PACKAGES[0],
    [selectedPkgId],
  );

  const filteredArtifacts = useMemo(() => {
    return REFERENCE_ARTIFACTS.filter((art) => {
      const matchesLayer =
        layerFilter === 'All' ||
        art.layer === layerFilter ||
        (layerFilter === 'Data' && art.layer === 'Data Adapter') ||
        (layerFilter === 'Test Suite' && art.layer === 'Integration');
      const q = artifactQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        art.filename.toLowerCase().includes(q) ||
        art.primaryFunction.toLowerCase().includes(q) ||
        art.layer.toLowerCase().includes(q);
      return matchesLayer && matchesQuery;
    });
  }, [artifactQuery, layerFilter]);

  const validation = useMemo(() => {
    try {
      const parsed = JSON.parse(graphJson) as CaseEntity;
      return { parseError: null as string | null, report: validateStoryGraph(parsed) };
    } catch (err) {
      return {
        parseError: err instanceof Error ? err.message : 'Invalid JSON syntax',
        report: null,
      };
    }
  }, [graphJson]);

  function handleInjectBrokenTarget() {
    try {
      const parsed = JSON.parse(graphJson) as CaseEntity;
      if (parsed.nodes?.[0]?.choices?.[0]) {
        parsed.nodes[0].choices[0].nextNodeId = 'missing_node_999';
      }
      setGraphJson(JSON.stringify(parsed, null, 2));
    } catch {
      setGraphJson(JSON.stringify(activeCase, null, 2));
    }
  }

  function handleResetGraphJson() {
    setGraphJson(JSON.stringify(activeCase, null, 2));
  }

  async function runGeminiAudit(mode: 'deep' | 'fast') {
    setAuditLoading(mode);
    setAuditError(null);
    setTeardownResult(null);
    try {
      const data = await geminiBridge.reasonAudit({
        mode,
        prompt:
          mode === 'deep'
            ? 'Perform a deep architectural and narrative state-machine audit of this case graph and FFCA layer contract. Identify any clue-gating bottlenecks, narrative pacing risks, or SQLite persistence edge cases.'
            : 'Provide a fast structural summary of this story case graph, its clue gates, and reachable endings.',
        contextJson: graphJson,
      });
      setAuditResult(data);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to complete Gemini audit');
    } finally {
      setAuditLoading(null);
    }
  }

  async function runReaTeardown() {
    setAuditLoading('teardown');
    setAuditError(null);
    setAuditResult(null);
    try {
      const data = await geminiBridge.teardownAudit({
        targetLabel: `${activeCase.id} (${selectedPkg.id})`,
        sourceContext: graphJson,
        mode: 'self_audit',
      });
      setTeardownResult(data);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to complete Mercurysi REA teardown');
    } finally {
      setAuditLoading(null);
    }
  }

  return (
    <div className="space-y-10">
      {/* Hero Header */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="max-w-2xl space-y-2">
          <div className="text-xs font-medium text-slate-500">
            Offline Story Architecture · Feature-First Clean Architecture · bad_girls_chat Blueprint
          </div>
          <h1 className="font-display text-3xl lg:text-4xl font-bold tracking-tight text-slate-900">
            Sovereign Narrative &amp; Local AI Operating Blueprint
          </h1>
          <p className="text-sm lg:text-base text-slate-600 leading-relaxed">
            Explore the inward dependency boundaries, swappable SQLite storage adapters,
            deterministic graph validation, and the 19 verified workspace artifacts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenStoryEngine}
            className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            Run Interactive Case
          </button>
        </div>
      </section>

      {/* 01. Feature-First Clean Architecture (FFCA) Layers */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-xl font-semibold text-slate-900">
            01. Feature-First Clean Architecture Boundaries
          </h2>
          <span className="text-xs text-slate-500 hidden sm:inline">
            Dependencies point strictly inward toward chat_domain
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 space-y-2">
            {FFCA_PACKAGES.map((pkg) => {
              const active = pkg.id === selectedPkg.id;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => setSelectedPkgId(pkg.id)}
                  className={`w-full text-left px-4 py-3 rounded-lg border transition-colors flex items-center justify-between gap-4 ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-medium truncate">{pkg.path}</div>
                    <div
                      className={`text-xs mt-0.5 ${
                        active ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {pkg.layer} Layer
                    </div>
                  </div>
                  <Layers className="w-4 h-4 shrink-0 opacity-75" />
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    {selectedPkg.id}
                  </h3>
                  <p className="text-xs font-mono text-slate-500">{selectedPkg.path}</p>
                </div>
                <span className="text-xs font-medium text-blue-700">
                  {selectedPkg.layer} Contract
                </span>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">
                {selectedPkg.responsibility}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
              <div>
                <div className="text-xs font-semibold text-slate-500 mb-1.5">
                  Allowed Imports
                </div>
                <ul className="space-y-1 text-xs font-mono text-slate-700">
                  {selectedPkg.allowedDependencies.map((dep) => (
                    <li key={dep}>{dep}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-500 mb-1.5">
                  Primary Exports
                </div>
                <ul className="space-y-1 text-xs font-mono text-slate-700">
                  {selectedPkg.keyExports.map((exp) => (
                    <li key={exp}>{exp}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 02. Story Graph Validator & Gemini Deep Reasoning Audit */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900">
              02. Story Graph Validator &amp; Gemini Reasoning Audit
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live TypeScript port of validate_story_data.dart paired with Gemini 4 Carbon high-thinking audit
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleInjectBrokenTarget}
              className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap"
            >
              Simulate Broken Target
            </button>
            <button
              type="button"
              onClick={handleResetGraphJson}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Reset Case JSON
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-4 flex flex-col">
            <label
              htmlFor="story-graph-json"
              className="text-xs font-semibold text-slate-600 mb-2 flex items-center justify-between"
            >
              <span>Story Asset Definition ({activeCase.id}.json)</span>
              <span className="font-mono text-slate-400">Editable JSON</span>
            </label>
            <textarea
              id="story-graph-json"
              value={graphJson}
              onChange={(e) => setGraphJson(e.target.value)}
              spellCheck={false}
              className="w-full h-80 font-mono text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3 focus:outline-2 focus:outline-blue-600 resize-y"
            />
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <span className="text-sm font-semibold text-slate-900">
                  Deterministic Validation Report
                </span>
                {validation.parseError ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                    <AlertTriangle className="w-4 h-4" />
                    JSON Parse Error
                  </span>
                ) : validation.report?.valid ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    Graph Valid
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                    <AlertTriangle className="w-4 h-4" />
                    Integrity Errors Detected
                  </span>
                )}
              </div>

              {validation.parseError ? (
                <p className="text-xs font-mono text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  {validation.parseError}
                </p>
              ) : validation.report ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-4 text-center py-2 border-b border-slate-100">
                    <div>
                      <div className="text-xs text-slate-500">Reachable Nodes</div>
                      <div className="font-mono tabular-nums text-lg font-semibold text-slate-900">
                        {validation.report.reachableNodes.length}/{validation.report.totalNodes}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Reachable Endings</div>
                      <div className="font-mono tabular-nums text-lg font-semibold text-slate-900">
                        {validation.report.reachableEndings.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Issues</div>
                      <div className="font-mono tabular-nums text-lg font-semibold text-slate-900">
                        {validation.report.issues.length}
                      </div>
                    </div>
                  </div>

                  {validation.report.issues.length === 0 ? (
                    <p className="text-sm text-slate-600">
                      All dialogue nodes, clue unlock gates, and terminal endings are reachable from{' '}
                      <code className="font-mono text-xs text-slate-900">
                        {activeCase.startNodeId}
                      </code>
                      .
                    </p>
                  ) : (
                    <ul className="space-y-2 max-h-36 overflow-y-auto">
                      {validation.report.issues.map((issue, idx) => (
                        <li
                          key={`${issue.code}-${idx}`}
                          className="text-xs p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800"
                        >
                          <span className="font-mono font-semibold">{issue.code}:</span>{' '}
                          {issue.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>

            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={auditLoading !== null}
                  onClick={() => runGeminiAudit('deep')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  <Brain className="w-3.5 h-3.5" />
                  {auditLoading === 'deep'
                    ? 'Thinking (Gemini 4 Carbon)...'
                    : 'Deep Audit · Gemini 4 Carbon (High Thinking)'}
                </button>
                <button
                  type="button"
                  disabled={auditLoading !== null}
                  onClick={() => runGeminiAudit('fast')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-50 transition-colors"
                >
                  <Zap className="w-3.5 h-3.5" />
                  {auditLoading === 'fast'
                    ? 'Summarizing...'
                    : 'Fast Check · Flash Lite'}
                </button>
                <button
                  type="button"
                  disabled={auditLoading !== null}
                  onClick={runReaTeardown}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50 transition-colors"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {auditLoading === 'teardown' ? 'Running REA...' : 'Mercurysi REA Teardown'}
                </button>
              </div>

              {auditError && (
                <div
                  role="alert"
                  className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3"
                >
                  {auditError}
                </div>
              )}

              {auditResult && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2 max-h-48 overflow-y-auto">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                    <span>
                      {auditResult.model} · Thinking: {auditResult.thinkingLevel}
                    </span>
                    <span className="tabular-nums">{auditResult.elapsedMs} ms</span>
                  </div>
                  <div className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                    {auditResult.text}
                  </div>
                </div>
              )}

              {teardownResult && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5 max-h-56 overflow-y-auto">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                    <span>Mercurysi REA Card · {teardownResult.model}</span>
                    <span className="tabular-nums">{teardownResult.elapsedMs} ms</span>
                  </div>
                  <p className="text-xs text-slate-800 leading-relaxed">
                    {teardownResult.card.targetSummary}
                  </p>
                  {teardownResult.card.securityFindings.length > 0 && (
                    <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                      {teardownResult.card.securityFindings.map((finding, idx) => (
                        <li key={idx}>{finding}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 03. Swappable SQLite Persistence Schema */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-semibold text-slate-900">
          03. Offline SQLite Persistence Tables (Drift)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {SQLITE_TABLES.map((tbl) => (
            <div
              key={tbl.name}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="font-mono text-sm font-semibold text-slate-900">{tbl.name}</h3>
                <span className="text-xs font-mono text-slate-500">PK: {tbl.primaryKey}</span>
              </div>
              <p className="text-xs text-slate-600">{tbl.purpose}</p>
              <table className="w-full text-left border-t border-slate-100">
                <thead>
                  <tr className="text-xs text-slate-500 border-b border-slate-100">
                    <th className="py-1.5 font-medium">Column</th>
                    <th className="py-1.5 font-medium">Type</th>
                    <th className="py-1.5 font-medium">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {tbl.columns.map((col) => (
                    <tr key={col.name}>
                      <td className="py-1.5 font-mono text-slate-900 pr-2">{col.name}</td>
                      <td className="py-1.5 font-mono text-slate-500 pr-2 whitespace-nowrap">
                        {col.type}
                      </td>
                      <td className="py-1.5 text-slate-600">{col.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </section>

      {/* 04. 19 Workspace Artifacts Matrix */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900">
              04. Verified Reference Artifacts ({REFERENCE_ARTIFACTS.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete bad_girls_chat reference artifact directory mapped by layer
            </p>
          </div>
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={artifactQuery}
              onChange={(e) => setArtifactQuery(e.target.value)}
              placeholder="Filter artifacts by name or role..."
              aria-label="Filter artifacts by name or role"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-blue-600"
            />
          </div>
        </div>

        <div
          role="group"
          aria-label="Filter artifacts by architectural layer"
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit"
        >
          {LAYER_FILTERS.map((layer) => (
            <button
              key={layer}
              type="button"
              onClick={() => setLayerFilter(layer)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                layerFilter === layer
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {layer}
            </button>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">#</th>
                  <th className="py-3 px-4 font-semibold">Artifact Filename</th>
                  <th className="py-3 px-4 font-semibold">Layer</th>
                  <th className="py-3 px-4 font-semibold">Primary Architectural Function</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredArtifacts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-slate-500">
                      No artifacts match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredArtifacts.map((art, index) => (
                    <tr key={art.filename} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-400">
                        {String(index + 1).padStart(2, '0')}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2">
                          <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
                          {art.filename}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {art.layer}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">
                        {art.primaryFunction}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
