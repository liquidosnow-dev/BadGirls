import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Search, X } from 'lucide-react';
import type { CaseEntity, ClueEntity } from '../domain/blueprintData';
import {
  type ChoiceHistoryRecord,
  type ClueManager,
  computeHighlightRanges,
  type HighlightRange,
  type UnlockedClueEvent,
} from '../domain/storyEngine';
import { ClueTimelineViz } from './ClueTimelineViz';

interface ClueSheetProps {
  open: boolean;
  onClose: () => void;
  activeCase: CaseEntity;
  unlockedClues: ClueEntity[];
  unlockedClueTimeline: UnlockedClueEvent[];
  choiceHistory: ChoiceHistoryRecord[];
  clueManager: ClueManager;
}

function HighlightedText({
  text,
  ranges,
}: {
  text: string;
  ranges: HighlightRange[];
}) {
  if (!ranges || ranges.length === 0) {
    return <>{text}</>;
  }

  const parts: Array<{ slice: string; highlighted: boolean; key: string }> = [];
  let cursor = 0;

  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    const start = Math.max(cursor, Math.min(text.length, r.start));
    const end = Math.max(start, Math.min(text.length, r.end));
    if (start > cursor) {
      parts.push({
        slice: text.slice(cursor, start),
        highlighted: false,
        key: `plain_${i}_${cursor}`,
      });
    }
    if (end > start) {
      parts.push({
        slice: text.slice(start, end),
        highlighted: true,
        key: `mark_${i}_${start}`,
      });
    }
    cursor = end;
  }

  if (cursor < text.length) {
    parts.push({
      slice: text.slice(cursor),
      highlighted: false,
      key: `tail_${cursor}`,
    });
  }

  return (
    <>
      {parts.map((part) =>
        part.highlighted ? (
          <mark
            key={part.key}
            className="bg-amber-200/90 text-slate-950 rounded px-0.5 font-semibold"
          >
            {part.slice}
          </mark>
        ) : (
          <span key={part.key}>{part.slice}</span>
        ),
      )}
    </>
  );
}

export function ClueSheet({
  open,
  onClose,
  activeCase,
  unlockedClues,
  unlockedClueTimeline,
  choiceHistory,
  clueManager,
}: ClueSheetProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [clueCategoryFilter, setClueCategoryFilter] = useState<ClueEntity['category'] | 'All'>('All');
  const [clueViewScope, setClueViewScope] = useState<'unlocked' | 'all'>('unlocked');
  const [selectedTimelineClueId, setSelectedTimelineClueId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const unlockedIds = useMemo(
    () => new Set(unlockedClues.map((c) => c.id)),
    [unlockedClues],
  );

  const timelineByClueId = useMemo(
    () => new Map(unlockedClueTimeline.map((ev) => [ev.clue.id, ev])),
    [unlockedClueTimeline],
  );

  const unlockedSearchResults = useMemo(() => {
    const matchedEntities = clueManager.searchClues(searchQuery, activeCase);
    const matchedIdSet = new Set(matchedEntities.map((c) => c.id));
    const indexedResults = clueManager.searchUnlockedClues(activeCase, searchQuery, {
      category: clueCategoryFilter,
      history: choiceHistory,
    });
    const indexedById = new Map(indexedResults.map((res) => [res.clue.id, res]));
    const tokens = searchQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return matchedEntities
      .filter((clue) => clueCategoryFilter === 'All' || clue.category === clueCategoryFilter)
      .map((clue, index) => {
        const indexed = indexedById.get(clue.id);
        const ev = timelineByClueId.get(clue.id);
        if (indexed) {
          return indexed;
        }
        return {
          clue,
          unlockedAt: ev?.unlockedAt ?? Date.now(),
          order: ev?.order ?? index + 1,
          keywords: ev?.keywords ?? [],
          matchedKeywords: tokens.filter((t) => ev?.keywords.includes(t)),
          matchedTokens: tokens,
          titleHighlights: computeHighlightRanges(clue.title, tokens),
          summaryHighlights: computeHighlightRanges(clue.summary, tokens),
          score: 1,
        };
      })
      .filter((item) => matchedIdSet.has(item.clue.id))
      .sort((a, b) => b.score - a.score || a.order - b.order);
  }, [clueManager, activeCase, searchQuery, clueCategoryFilter, choiceHistory, timelineByClueId, unlockedClues]);

  const unlockedKeywords = useMemo(() => {
    const searchableTexts = unlockedClues.map(
      (c) => `${c.title.toLowerCase()} ${c.summary.toLowerCase()}`,
    );
    return clueManager
      .getUnlockedKeywords(activeCase, choiceHistory)
      .filter((kw) => searchableTexts.some((txt) => txt.includes(kw)))
      .slice(0, 8);
  }, [clueManager, activeCase, choiceHistory, unlockedClues]);

  const totalHighlightHits = useMemo(
    () =>
      unlockedSearchResults.reduce(
        (acc, res) => acc + res.titleHighlights.length + res.summaryHighlights.length,
        0,
      ),
    [unlockedSearchResults],
  );

  if (!open) return null;

  const isFiltering = searchQuery.trim().length > 0 || clueCategoryFilter !== 'All';
  const showAllCaseClues = clueViewScope === 'all' && !searchQuery.trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Evidence Locker"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50"
    >
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xl flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-slate-700" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                ClueSheet · Evidence Locker
              </h3>
              <p className="text-xs text-slate-500 tabular-nums">
                {unlockedClues.length} of {activeCase.clues.length} clues discovered in {activeCase.code}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Evidence Locker"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input Header pinned at top of ClueSheet modal */}
        <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/70 shrink-0 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim()) {
                    setClueViewScope('unlocked');
                  }
                }}
                aria-label="Search unlocked clues by keyword"
                placeholder="Search unlocked clues by title or description (e.g. cipher, brass, jcs)..."
                className="w-full pl-9 pr-9 py-2 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-2 focus:outline-blue-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear clue search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {searchQuery.trim() && (
                <span
                  data-testid="clue-search-match-count"
                  className="px-2.5 py-1 text-xs font-mono font-medium bg-amber-100 text-amber-950 rounded-md tabular-nums"
                >
                  {unlockedSearchResults.length} clue{unlockedSearchResults.length === 1 ? '' : 's'} · {totalHighlightHits} highlight{totalHighlightHits === 1 ? '' : 's'}
                </span>
              )}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setClueViewScope('unlocked')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    !showAllCaseClues
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Unlocked ({unlockedClues.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setClueViewScope('all');
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    showAllCaseClues
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All ({activeCase.clues.length})
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['All', 'Physical', 'Cryptographic', 'Testimonial'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setClueCategoryFilter(cat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    clueCategoryFilter === cat
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {unlockedKeywords.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-500">Keywords:</span>
                {unlockedKeywords.map((kw) => {
                  const active = searchQuery.trim().toLowerCase() === kw;
                  return (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => {
                        setClueViewScope('unlocked');
                        setSearchQuery(active ? '' : kw);
                      }}
                      className={`px-2 py-0.5 text-xs font-mono rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {kw}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* D3 Chronological Discovery Path */}
          <ClueTimelineViz
            events={unlockedClueTimeline}
            selectedClueId={selectedTimelineClueId}
            onSelectClue={(clueId) => setSelectedTimelineClueId(clueId)}
          />

          {/* Searchable Unlocked Evidence Index */}
          <section aria-label="Searchable Unlocked Evidence Index" className="space-y-3">

            {/* Filtered Clue Results */}
            {showAllCaseClues ? (
              <div className="space-y-2.5">
                {activeCase.clues
                  .filter(
                    (clue) =>
                      clueCategoryFilter === 'All' || clue.category === clueCategoryFilter,
                  )
                  .map((clue: ClueEntity) => {
                    const discovered = unlockedIds.has(clue.id);
                    const ev = timelineByClueId.get(clue.id);
                    return (
                      <div
                        key={clue.id}
                        className={`p-4 rounded-lg border ${
                          discovered
                            ? 'bg-white border-slate-200'
                            : 'bg-slate-50 border-slate-200 opacity-75'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-1 tabular-nums">
                          <span className="font-mono">
                            {ev ? `#${ev.order} · ` : ''}
                            {clue.id}
                          </span>
                          <span>
                            {clue.category} · {discovered ? 'Unlocked' : 'Undiscovered'}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-slate-900">
                          {discovered ? clue.title : 'Locked Evidence Item'}
                        </div>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          {discovered
                            ? clue.summary
                            : `Advance through node ${clue.discoveredAtNodeId} to uncover this evidence.`}
                        </p>
                      </div>
                    );
                  })}
              </div>
            ) : unlockedSearchResults.length === 0 ? (
              <div className="p-5 rounded-lg border border-slate-200 bg-slate-50 text-center space-y-2">
                <div className="text-xs font-semibold text-slate-800">
                  {unlockedClues.length === 0
                    ? 'No clues unlocked yet in this session'
                    : 'No unlocked clues match your search filter'}
                </div>
                <p className="text-xs text-slate-500">
                  {unlockedClues.length === 0
                    ? 'Select choices marked "Yields new evidence clue" in ChatScreen or switch to All to preview locked case slots.'
                    : 'Try another keyword or clear active filters.'}
                </p>
                {isFiltering && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setClueCategoryFilter('All');
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                  >
                    Clear Filter
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {unlockedSearchResults.map((result) => {
                  const ev = timelineByClueId.get(result.clue.id);
                  const isSelected = selectedTimelineClueId === result.clue.id;
                  const unlockClock = new Date(result.unlockedAt).toLocaleTimeString([], {
                    hour12: false,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  });
                  return (
                    <button
                      key={result.clue.id}
                      type="button"
                      onClick={() => setSelectedTimelineClueId(result.clue.id)}
                      className={`w-full text-left p-4 rounded-lg border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                        isSelected
                          ? 'bg-blue-50/40 border-blue-600'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-1 tabular-nums">
                        <span className="font-mono">
                          #{result.order} · {result.clue.id}
                        </span>
                        <span>
                          {result.clue.category} · Unlocked {unlockClock}
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900">
                        <HighlightedText
                          text={result.clue.title}
                          ranges={result.titleHighlights}
                        />
                      </div>
                      <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                        <HighlightedText
                          text={result.clue.summary}
                          ranges={result.summaryHighlights}
                        />
                      </p>
                      <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                        <span>
                          Source: {ev?.sourceSpeaker ?? 'Investigator'} ({result.clue.discoveredAtNodeId})
                        </span>
                        <span className="font-mono">
                          {result.matchedKeywords.length > 0
                            ? `Matched: ${result.matchedKeywords.join(', ')}`
                            : result.keywords.slice(0, 5).join(' · ')}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
