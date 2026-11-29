import {
  type CaseEntity,
  type ChoiceEntity,
  type ClueEntity,
  type DialogueNodeEntity,
  type EndingEntity,
  STORY_CASES,
} from './blueprintData';

export type StorageDriverType = 'persistentLocal' | 'inMemory';

export interface UnlockedClueRow {
  caseId: string;
  clueId: string;
  unlockedAt: number;
}

export interface UnlockedCluesTable {
  getUnlockedClueIds(caseId: string): string[];
  unlockClue(caseId: string, clueId: string, unlockedAt?: number): void;
  getUnlockedClueRows?(caseId: string): UnlockedClueRow[];
}

export type UnlockedCluesTableDriver = UnlockedCluesTable;

export class TrackedUnlockedCluesTable implements UnlockedCluesTable {
  private readonly timestamps = new Map<string, number>();

  constructor(private readonly driver: UnlockedCluesTable) {}

  private compositeKey(caseId: string, clueId: string): string {
    return `${caseId}::${clueId}`;
  }

  getUnlockedClueIds(caseId: string): string[] {
    return this.driver.getUnlockedClueIds(caseId);
  }

  unlockClue(caseId: string, clueId: string, unlockedAt?: number): void {
    const key = this.compositeKey(caseId, clueId);
    const ts = unlockedAt ?? Date.now();
    if (!this.timestamps.has(key)) {
      this.timestamps.set(key, ts);
    }
    this.driver.unlockClue(caseId, clueId, ts);
  }

  getUnlockedClueRows(caseId: string): UnlockedClueRow[] {
    if (this.driver.getUnlockedClueRows) {
      const driverRows = this.driver.getUnlockedClueRows(caseId);
      for (const row of driverRows) {
        const key = this.compositeKey(caseId, row.clueId);
        if (row.unlockedAt > 0 && !this.timestamps.has(key)) {
          this.timestamps.set(key, row.unlockedAt);
        }
      }
    }
    return this.getUnlockedClueIds(caseId).map((clueId, idx) => ({
      caseId,
      clueId,
      unlockedAt:
        this.timestamps.get(this.compositeKey(caseId, clueId)) ??
        this.driver.getUnlockedClueRows?.(caseId).find((r) => r.clueId === clueId)?.unlockedAt ??
        idx + 1,
    }));
  }

  getRows(caseId: string): UnlockedClueRow[] {
    return this.getUnlockedClueRows(caseId);
  }
}

export interface ClueGateCheck {
  choice: ChoiceEntity;
  unlocked: boolean;
  missingClueId?: string;
  lockReason?: string;
}

export interface UnlockedClueEvent {
  order: number;
  clue: ClueEntity;
  unlockedAt: number;
  sourceNodeId: string;
  sourceNodeTimestamp: string;
  sourceSpeaker: string;
  viaChoiceId?: string;
  viaChoiceLabel?: string;
  keywords: string[];
}

export interface HighlightRange {
  start: number;
  end: number;
}

export interface ClueSearchIndexEntry {
  clue: ClueEntity;
  unlockedAt: number;
  order: number;
  keywords: string[];
  searchableText: string;
  normalizedTokens: string[];
}

export interface InvertedClueIndex {
  entriesByClueId: Map<string, ClueSearchIndexEntry>;
  postings: Map<string, Set<string>>;
}

export interface ClueSearchResult {
  clue: ClueEntity;
  unlockedAt: number;
  order: number;
  keywords: string[];
  matchedKeywords: string[];
  matchedTokens: string[];
  titleHighlights: HighlightRange[];
  summaryHighlights: HighlightRange[];
  score: number;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'from', 'with', 'that', 'this', 'into', 'your',
  'who', 'was', 'were', 'are', 'but', 'not', 'you', 'his', 'her', 'its',
  'before', 'after', 'three', 'one', 'two', 'under', 'beneath', 'against',
  'about', 'across', 'among', 'around', 'between', 'through', 'while',
  'where', 'when', 'which', 'there', 'their', 'would', 'could', 'should',
  'still', 'straight', 'first', 'pull', 'back', 'step', 'look', 'take',
]);

export function computeHighlightRanges(text: string, queryTokens: string[]): HighlightRange[] {
  if (!text || queryTokens.length === 0) return [];
  const lower = text.toLowerCase();
  const rawRanges: HighlightRange[] = [];

  for (const rawToken of queryTokens) {
    const token = rawToken.trim().toLowerCase();
    if (!token) continue;
    let searchFrom = 0;
    while (searchFrom < lower.length) {
      const idx = lower.indexOf(token, searchFrom);
      if (idx === -1) break;
      rawRanges.push({ start: idx, end: idx + token.length });
      searchFrom = idx + Math.max(1, token.length);
    }
  }

  if (rawRanges.length === 0) return [];
  rawRanges.sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: HighlightRange[] = [rawRanges[0]];
  for (let i = 1; i < rawRanges.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = rawRanges[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

function tokenizeForFullText(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

function extractClueKeywords(
  clue: ClueEntity,
  extraTerms: string[] = [],
): string[] {
  const rawSources = [
    clue.title,
    clue.category,
    clue.summary,
    clue.id.replace(/^clue_/, '').replace(/_/g, ' '),
    clue.discoveredAtNodeId.replace(/^node_\d+_/, '').replace(/_/g, ' '),
    ...extraTerms,
  ];
  const seen = new Set<string>();
  for (const src of rawSources) {
    const tokens = src
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => {
        if (t.length < 3 && t !== '0x') return false;
        if (/^\d+$/.test(t)) return false;
        return !STOP_WORDS.has(t);
      });
    for (const token of tokens) {
      seen.add(token);
    }
  }
  return Array.from(seen);
}

export class ClueManager {
  public readonly table: TrackedUnlockedCluesTable;
  private readonly registeredCases = new Map<string, CaseEntity>();

  constructor(driver: UnlockedCluesTable, initialCase?: CaseEntity) {
    this.table =
      driver instanceof TrackedUnlockedCluesTable
        ? driver
        : new TrackedUnlockedCluesTable(driver);
    if (initialCase) {
      this.registerCase(initialCase);
    }
  }

  registerCase(caseEntity: CaseEntity): void {
    this.registeredCases.set(caseEntity.id, caseEntity);
  }

  getUnlockedIds(caseId: string): Set<string> {
    return new Set(this.table.getUnlockedClueIds(caseId));
  }

  getUnlockedClues(caseEntity: CaseEntity): ClueEntity[] {
    this.registerCase(caseEntity);
    const unlockedIds = this.getUnlockedIds(caseEntity.id);
    return caseEntity.clues.filter((clue) => unlockedIds.has(clue.id));
  }

  hasClue(caseId: string, clueId: string): boolean {
    return this.getUnlockedIds(caseId).has(clueId);
  }

  unlockClue(
    caseEntity: CaseEntity,
    clueId: string,
    unlockedAt?: number,
  ): ClueEntity | undefined {
    this.registerCase(caseEntity);
    const clue = caseEntity.clues.find((c) => c.id === clueId);
    if (!clue) {
      return undefined;
    }
    const alreadyUnlocked = this.hasClue(caseEntity.id, clueId);
    this.table.unlockClue(caseEntity.id, clueId, unlockedAt);
    return alreadyUnlocked ? undefined : clue;
  }

  isChoiceEnabled(caseId: string, choice: ChoiceEntity): boolean {
    if (!choice.condition?.requiredClueId) {
      return true;
    }
    return this.hasClue(caseId, choice.condition.requiredClueId);
  }

  evaluateNodeChoices(
    caseId: string,
    node: DialogueNodeEntity,
  ): ClueGateCheck[] {
    const unlockedIds = this.getUnlockedIds(caseId);
    return node.choices.map((choice) => {
      if (!choice.condition?.requiredClueId) {
        return { choice, unlocked: true };
      }
      const requiredId = choice.condition.requiredClueId;
      const unlocked = unlockedIds.has(requiredId);
      return {
        choice,
        unlocked,
        missingClueId: unlocked ? undefined : requiredId,
        lockReason: unlocked ? undefined : choice.condition.lockReason,
      };
    });
  }

  buildDiscoveryTimeline(
    caseEntity: CaseEntity,
    history: ChoiceHistoryRecord[] = [],
  ): UnlockedClueEvent[] {
    const rows = this.table.getUnlockedClueRows(caseEntity.id);
    const clueMap = new Map(caseEntity.clues.map((c) => [c.id, c]));
    const nodeMap = new Map(caseEntity.nodes.map((n) => [n.id, n]));

    // Map each clueId to the earliest history entry whose choice unlocked it
    const choiceUnlockLookup = new Map<
      string,
      { choice: ChoiceEntity; record: ChoiceHistoryRecord }
    >();
    for (const record of history) {
      const originNode = nodeMap.get(record.nodeId);
      const selectedChoice = originNode?.choices.find((c) => c.id === record.choiceId);
      if (selectedChoice?.unlockClueId && !choiceUnlockLookup.has(selectedChoice.unlockClueId)) {
        choiceUnlockLookup.set(selectedChoice.unlockClueId, {
          choice: selectedChoice,
          record,
        });
      }
    }

    const events: Omit<UnlockedClueEvent, 'order'>[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const clue = clueMap.get(row.clueId);
      if (!clue) continue;

      const match = choiceUnlockLookup.get(clue.id);
      const sourceNode =
        nodeMap.get(clue.discoveredAtNodeId) ??
        (match ? nodeMap.get(match.record.nodeId) : undefined);

      const effectiveTimestamp =
        row.unlockedAt > 1000
          ? row.unlockedAt
          : match?.record.chosenAt ?? Date.now() + i;

      const extraTerms = [
        sourceNode?.speakerName ?? '',
        match?.choice.label ?? '',
      ].filter(Boolean);

      events.push({
        clue,
        unlockedAt: effectiveTimestamp,
        sourceNodeId: clue.discoveredAtNodeId,
        sourceNodeTimestamp: sourceNode?.timestamp ?? '00:00',
        sourceSpeaker: sourceNode?.speakerName ?? 'Investigator',
        viaChoiceId: match?.choice.id,
        viaChoiceLabel: match?.choice.label,
        keywords: extractClueKeywords(clue, extraTerms),
      });
    }

    events.sort((a, b) => a.unlockedAt - b.unlockedAt);
    return events.map((ev, index) => ({
      ...ev,
      order: index + 1,
    }));
  }

  buildSearchIndex(
    caseEntity: CaseEntity,
    history: ChoiceHistoryRecord[] = [],
  ): ClueSearchIndexEntry[] {
    const timeline = this.buildDiscoveryTimeline(caseEntity, history);
    return timeline.map((event) => {
      const searchableText = [
        event.clue.id,
        event.clue.title,
        event.clue.category,
        event.clue.summary,
        event.sourceNodeId,
        event.sourceSpeaker,
        event.viaChoiceLabel ?? '',
        ...event.keywords,
      ]
        .join(' ')
        .toLowerCase();

      return {
        clue: event.clue,
        unlockedAt: event.unlockedAt,
        order: event.order,
        keywords: event.keywords,
        searchableText,
        normalizedTokens: Array.from(new Set(tokenizeForFullText(searchableText))),
      };
    });
  }

  /**
   * Builds an inverted full-text token index over all unlocked clues for fast term lookup.
   */
  buildFullTextIndex(
    caseEntity: CaseEntity,
    history: ChoiceHistoryRecord[] = [],
  ): InvertedClueIndex {
    const entries = this.buildSearchIndex(caseEntity, history);
    const entriesByClueId = new Map<string, ClueSearchIndexEntry>();
    const postings = new Map<string, Set<string>>();

    for (const entry of entries) {
      entriesByClueId.set(entry.clue.id, entry);
      for (const token of entry.normalizedTokens) {
        let bucket = postings.get(token);
        if (!bucket) {
          bucket = new Set<string>();
          postings.set(token, bucket);
        }
        bucket.add(entry.clue.id);
      }
    }

    return { entriesByClueId, postings };
  }

  getUnlockedKeywords(
    caseEntity: CaseEntity,
    history: ChoiceHistoryRecord[] = [],
  ): string[] {
    const entries = this.buildSearchIndex(caseEntity, history);
    const freq = new Map<string, number>();
    for (const entry of entries) {
      for (const kw of entry.keywords) {
        freq.set(kw, (freq.get(kw) ?? 0) + 1);
      }
    }
    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([kw]) => kw);
  }

  searchUnlockedClues(
    caseEntity: CaseEntity,
    query: string,
    options?: {
      category?: ClueEntity['category'] | 'All';
      history?: ChoiceHistoryRecord[];
    },
  ): ClueSearchResult[] {
    const fullTextIndex = this.buildFullTextIndex(caseEntity, options?.history ?? []);
    const category = options?.category ?? 'All';
    const queryTokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 0);

    const results: ClueSearchResult[] = [];
    for (const entry of fullTextIndex.entriesByClueId.values()) {
      if (category !== 'All' && entry.clue.category !== category) {
        continue;
      }
      if (queryTokens.length === 0) {
        results.push({
          clue: entry.clue,
          unlockedAt: entry.unlockedAt,
          order: entry.order,
          keywords: entry.keywords,
          matchedKeywords: [],
          matchedTokens: [],
          titleHighlights: [],
          summaryHighlights: [],
          score: 1,
        });
        continue;
      }

      const matchedKeywords = new Set<string>();
      const matchedTokens = new Set<string>();
      let score = 0;
      let allMatched = true;

      for (const token of queryTokens) {
        let tokenMatched = false;

        // Exact posting hit in inverted full-text index
        if (fullTextIndex.postings.get(token)?.has(entry.clue.id)) {
          score += 4;
          matchedTokens.add(token);
          tokenMatched = true;
        }

        // Field weights: Title > Keywords > Summary/Metadata
        if (entry.clue.title.toLowerCase().includes(token)) {
          score += 5;
          matchedTokens.add(token);
          tokenMatched = true;
        }

        for (const kw of entry.keywords) {
          if (kw === token) {
            score += 4;
            matchedKeywords.add(kw);
            tokenMatched = true;
          } else if (kw.startsWith(token) || kw.includes(token)) {
            score += 2;
            matchedKeywords.add(kw);
            tokenMatched = true;
          }
        }

        if (!tokenMatched && entry.searchableText.includes(token)) {
          score += 1;
          matchedTokens.add(token);
          tokenMatched = true;
        }

        if (!tokenMatched) {
          allMatched = false;
          break;
        }
      }

      if (allMatched) {
        const highlightQueryTerms = Array.from(new Set([...queryTokens, ...matchedTokens]));
        results.push({
          clue: entry.clue,
          unlockedAt: entry.unlockedAt,
          order: entry.order,
          keywords: entry.keywords,
          matchedKeywords: Array.from(matchedKeywords),
          matchedTokens: Array.from(matchedTokens),
          titleHighlights: computeHighlightRanges(entry.clue.title, highlightQueryTerms),
          summaryHighlights: computeHighlightRanges(entry.clue.summary, highlightQueryTerms),
          score,
        });
      }
    }

    return results.sort((a, b) => b.score - a.score || a.order - b.order);
  }

  /**
   * Performs a case-insensitive search across the titles and descriptions (summaries)
   * of all unlocked clues, returning matching ClueEntity objects.
   */
  searchClues(query: string, caseEntity?: CaseEntity): ClueEntity[] {
    if (caseEntity) {
      this.registerCase(caseEntity);
    }

    const scopeCases: CaseEntity[] = caseEntity
      ? [caseEntity]
      : [
          ...this.registeredCases.values(),
          ...STORY_CASES.filter((bundled) => !this.registeredCases.has(bundled.id)),
        ];

    const unlockedById = new Map<string, ClueEntity>();
    for (const candidateCase of scopeCases) {
      for (const clue of this.getUnlockedClues(candidateCase)) {
        if (!unlockedById.has(clue.id)) {
          unlockedById.set(clue.id, clue);
        }
      }
    }

    const unlockedClues = Array.from(unlockedById.values());
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
      return unlockedClues;
    }

    const queryTokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return unlockedClues.filter((clue) => {
      const titleLower = clue.title.toLowerCase();
      const descriptionLower = clue.summary.toLowerCase();
      if (titleLower.includes(normalizedQuery) || descriptionLower.includes(normalizedQuery)) {
        return true;
      }
      return queryTokens.every(
        (token) => titleLower.includes(token) || descriptionLower.includes(token),
      );
    });
  }
}

export interface ChoiceHistoryRecord {
  id: number;
  caseId: string;
  nodeId: string;
  choiceId: string;
  choiceLabel: string;
  chosenAt: number;
}

export interface PlayerProgressRecord {
  caseId: string;
  currentNodeId: string;
  endingId?: string;
  updatedAt: number;
}

export const STORYCORE_SCHEMA_VERSION = 2;
export const MAX_CHOICE_HISTORY_ENTRIES = 500;

export interface StorageHealthReport {
  status: 'healthy' | 'recovered_corruption' | 'degraded_in_memory';
  schemaVersion: number;
  quarantinedKeys: string[];
  migratedFromVersion?: number;
}

export interface StorageAdapter extends UnlockedCluesTable {
  readonly driverType: StorageDriverType;
  getProgress(caseId: string): PlayerProgressRecord | null;
  saveProgress(record: PlayerProgressRecord): void;
  getChoiceHistory(caseId: string): ChoiceHistoryRecord[];
  appendChoiceHistory(record: Omit<ChoiceHistoryRecord, 'id'>): ChoiceHistoryRecord;
  resetCase(caseId: string): void;
  getStorageHealth?(): StorageHealthReport;
  runAtomicTransaction?<T>(fn: () => T): T;
}

export class InMemoryStorageAdapter implements StorageAdapter {
  readonly driverType: StorageDriverType = 'inMemory';
  private progress = new Map<string, PlayerProgressRecord>();
  private clues = new Map<string, Map<string, number>>();
  private history = new Map<string, ChoiceHistoryRecord[]>();
  private nextId = 1;

  getStorageHealth(): StorageHealthReport {
    return {
      status: 'healthy',
      schemaVersion: STORYCORE_SCHEMA_VERSION,
      quarantinedKeys: [],
    };
  }

  getProgress(caseId: string): PlayerProgressRecord | null {
    return this.progress.get(caseId) ?? null;
  }

  saveProgress(record: PlayerProgressRecord): void {
    this.progress.set(record.caseId, { ...record });
  }

  getUnlockedClueIds(caseId: string): string[] {
    return Array.from(this.clues.get(caseId)?.keys() ?? []);
  }

  getUnlockedClueRows(caseId: string): UnlockedClueRow[] {
    const entries = Array.from(this.clues.get(caseId)?.entries() ?? []);
    return entries.map(([clueId, unlockedAt]) => ({
      caseId,
      clueId,
      unlockedAt,
    }));
  }

  unlockClue(caseId: string, clueId: string, unlockedAt?: number): void {
    const existing = this.clues.get(caseId) ?? new Map<string, number>();
    if (!existing.has(clueId)) {
      existing.set(clueId, unlockedAt ?? Date.now());
    }
    this.clues.set(caseId, existing);
  }

  getChoiceHistory(caseId: string): ChoiceHistoryRecord[] {
    return [...(this.history.get(caseId) ?? [])];
  }

  appendChoiceHistory(record: Omit<ChoiceHistoryRecord, 'id'>): ChoiceHistoryRecord {
    const list = this.history.get(record.caseId) ?? [];
    const last = list[list.length - 1];
    if (
      last &&
      last.nodeId === record.nodeId &&
      last.choiceId === record.choiceId &&
      last.chosenAt === record.chosenAt
    ) {
      return last;
    }
    const entry: ChoiceHistoryRecord = { ...record, id: this.nextId++ };
    list.push(entry);
    if (list.length > MAX_CHOICE_HISTORY_ENTRIES) {
      list.splice(0, list.length - MAX_CHOICE_HISTORY_ENTRIES);
    }
    this.history.set(record.caseId, list);
    return entry;
  }

  resetCase(caseId: string): void {
    this.progress.delete(caseId);
    this.clues.delete(caseId);
    this.history.delete(caseId);
  }

  runAtomicTransaction<T>(fn: () => T): T {
    const snapProgress = new Map(
      Array.from(this.progress.entries()).map(([k, v]) => [k, { ...v }]),
    );
    const snapClues = new Map(
      Array.from(this.clues.entries()).map(([k, v]) => [k, new Map(v)]),
    );
    const snapHistory = new Map(
      Array.from(this.history.entries()).map(([k, v]) => [k, v.map((row) => ({ ...row }))]),
    );
    const snapNextId = this.nextId;
    try {
      return fn();
    } catch (err) {
      this.progress = snapProgress;
      this.clues = snapClues;
      this.history = snapHistory;
      this.nextId = snapNextId;
      throw err;
    }
  }
}

export class BrowserLocalStorageAdapter implements StorageAdapter {
  readonly driverType: StorageDriverType = 'persistentLocal';
  private readonly prefix = 'storycore_sqlite_v1_';
  private fallback = new InMemoryStorageAdapter();
  private quarantinedKeys: string[] = [];
  private healthStatus: StorageHealthReport['status'] = 'healthy';
  private migratedFromVersion: number | undefined;
  private initialized = false;

  private hasStorage(): boolean {
    try {
      return typeof globalThis.localStorage !== 'undefined';
    } catch {
      this.healthStatus = 'degraded_in_memory';
      return false;
    }
  }

  private ensureMigrated(): void {
    if (this.initialized || !this.hasStorage()) return;
    this.initialized = true;
    try {
      const versionRaw = globalThis.localStorage.getItem(this.prefix + 'schema_version');
      const currentVersion = versionRaw ? Number.parseInt(versionRaw, 10) : 1;
      if (!Number.isFinite(currentVersion) || currentVersion < STORYCORE_SCHEMA_VERSION) {
        this.migratedFromVersion = Number.isFinite(currentVersion) ? currentVersion : 1;
        // Sanitize & deduplicate existing v1 structures during migration
        const clues = this.readJson<Record<string, string[]>>('clues', {}, isRecordOfStringArrays);
        for (const [cid, list] of Object.entries(clues)) {
          clues[cid] = Array.from(new Set(list));
        }
        this.writeJson('clues', clues);

        const history = this.readJson<Record<string, ChoiceHistoryRecord[]>>(
          'history',
          {},
          isRecordOfHistoryArrays,
        );
        for (const [cid, list] of Object.entries(history)) {
          history[cid] = list.slice(-MAX_CHOICE_HISTORY_ENTRIES);
        }
        this.writeJson('history', history);
        globalThis.localStorage.setItem(
          this.prefix + 'schema_version',
          String(STORYCORE_SCHEMA_VERSION),
        );
      }
    } catch {
      this.healthStatus = 'degraded_in_memory';
    }
  }

  private quarantineCorruptedKey(key: string, raw: string): void {
    try {
      const quarantineKey = `${this.prefix}corrupt_${key}_${Date.now()}`;
      globalThis.localStorage.setItem(quarantineKey, raw.slice(0, 2048));
      globalThis.localStorage.removeItem(this.prefix + key);
      if (!this.quarantinedKeys.includes(key)) {
        this.quarantinedKeys.push(key);
      }
      this.healthStatus = 'recovered_corruption';
    } catch {
      this.healthStatus = 'degraded_in_memory';
    }
  }

  private readJson<T>(
    key: string,
    defaultValue: T,
    validator?: (parsed: unknown) => parsed is T,
  ): T {
    if (!this.hasStorage()) return defaultValue;
    try {
      const raw = globalThis.localStorage.getItem(this.prefix + key);
      if (!raw) return defaultValue;
      const parsed: unknown = JSON.parse(raw);
      if (validator && !validator(parsed)) {
        this.quarantineCorruptedKey(key, raw);
        return defaultValue;
      }
      return parsed as T;
    } catch {
      const raw = globalThis.localStorage.getItem(this.prefix + key) ?? '';
      this.quarantineCorruptedKey(key, raw);
      return defaultValue;
    }
  }

  private writeJson(key: string, value: unknown): void {
    if (!this.hasStorage()) return;
    try {
      globalThis.localStorage.setItem(this.prefix + key, JSON.stringify(value));
    } catch {
      this.healthStatus = 'degraded_in_memory';
    }
  }

  repairCorruptedStore(): StorageHealthReport {
    this.initialized = false;
    this.ensureMigrated();
    this.readJson<Record<string, PlayerProgressRecord>>('progress', {}, isRecordOfObjects);
    this.readJson<Record<string, string[]>>('clues', {}, isRecordOfStringArrays);
    this.readJson<Record<string, Record<string, number>>>('clue_timestamps', {}, isRecordOfObjects);
    this.readJson<Record<string, ChoiceHistoryRecord[]>>('history', {}, isRecordOfHistoryArrays);
    return this.getStorageHealth();
  }

  getStorageHealth(): StorageHealthReport {
    this.ensureMigrated();
    return {
      status: this.hasStorage() ? this.healthStatus : 'degraded_in_memory',
      schemaVersion: STORYCORE_SCHEMA_VERSION,
      quarantinedKeys: [...this.quarantinedKeys],
      migratedFromVersion: this.migratedFromVersion,
    };
  }

  runAtomicTransaction<T>(fn: () => T): T {
    if (!this.hasStorage()) {
      return this.fallback.runAtomicTransaction(fn);
    }
    const keys = ['progress', 'clues', 'clue_timestamps', 'history'];
    const snapshot = keys.map((k) => [k, globalThis.localStorage.getItem(this.prefix + k)] as const);
    try {
      return fn();
    } catch (err) {
      for (const [k, raw] of snapshot) {
        try {
          if (raw === null) {
            globalThis.localStorage.removeItem(this.prefix + k);
          } else {
            globalThis.localStorage.setItem(this.prefix + k, raw);
          }
        } catch {
          // Best-effort rollback in restricted storage
        }
      }
      throw err;
    }
  }

  getProgress(caseId: string): PlayerProgressRecord | null {
    if (!this.hasStorage()) return this.fallback.getProgress(caseId);
    this.ensureMigrated();
    const all = this.readJson<Record<string, PlayerProgressRecord>>(
      'progress',
      {},
      isRecordOfObjects,
    );
    return all[caseId] ?? null;
  }

  saveProgress(record: PlayerProgressRecord): void {
    if (!this.hasStorage()) {
      this.fallback.saveProgress(record);
      return;
    }
    this.ensureMigrated();
    const all = this.readJson<Record<string, PlayerProgressRecord>>(
      'progress',
      {},
      isRecordOfObjects,
    );
    all[record.caseId] = { ...record };
    this.writeJson('progress', all);
  }

  getUnlockedClueIds(caseId: string): string[] {
    if (!this.hasStorage()) return this.fallback.getUnlockedClueIds(caseId);
    this.ensureMigrated();
    const all = this.readJson<Record<string, string[]>>('clues', {}, isRecordOfStringArrays);
    return all[caseId] ?? [];
  }

  getUnlockedClueRows(caseId: string): UnlockedClueRow[] {
    if (!this.hasStorage()) return this.fallback.getUnlockedClueRows(caseId);
    this.ensureMigrated();
    const ids = this.getUnlockedClueIds(caseId);
    const meta = this.readJson<Record<string, Record<string, number>>>(
      'clue_timestamps',
      {},
      isRecordOfObjects,
    );
    const caseMeta = meta[caseId] ?? {};
    return ids.map((clueId, idx) => ({
      caseId,
      clueId,
      unlockedAt: caseMeta[clueId] ?? idx + 1,
    }));
  }

  unlockClue(caseId: string, clueId: string, unlockedAt?: number): void {
    if (!this.hasStorage()) {
      this.fallback.unlockClue(caseId, clueId, unlockedAt);
      return;
    }
    this.ensureMigrated();
    const all = this.readJson<Record<string, string[]>>('clues', {}, isRecordOfStringArrays);
    const set = new Set(all[caseId] ?? []);
    const isNew = !set.has(clueId);
    set.add(clueId);
    all[caseId] = Array.from(set);
    this.writeJson('clues', all);

    if (isNew) {
      const meta = this.readJson<Record<string, Record<string, number>>>(
        'clue_timestamps',
        {},
        isRecordOfObjects,
      );
      meta[caseId] = meta[caseId] ?? {};
      if (!meta[caseId][clueId]) {
        meta[caseId][clueId] = unlockedAt ?? Date.now();
        this.writeJson('clue_timestamps', meta);
      }
    }
  }

  getChoiceHistory(caseId: string): ChoiceHistoryRecord[] {
    if (!this.hasStorage()) return this.fallback.getChoiceHistory(caseId);
    this.ensureMigrated();
    const all = this.readJson<Record<string, ChoiceHistoryRecord[]>>(
      'history',
      {},
      isRecordOfHistoryArrays,
    );
    return all[caseId] ?? [];
  }

  appendChoiceHistory(record: Omit<ChoiceHistoryRecord, 'id'>): ChoiceHistoryRecord {
    if (!this.hasStorage()) return this.fallback.appendChoiceHistory(record);
    this.ensureMigrated();
    const all = this.readJson<Record<string, ChoiceHistoryRecord[]>>(
      'history',
      {},
      isRecordOfHistoryArrays,
    );
    const list = all[record.caseId] ?? [];
    const last = list[list.length - 1];
    if (
      last &&
      last.nodeId === record.nodeId &&
      last.choiceId === record.choiceId &&
      last.chosenAt === record.chosenAt
    ) {
      return last;
    }
    const entry: ChoiceHistoryRecord = {
      ...record,
      id: list.length > 0 ? list[list.length - 1].id + 1 : 1,
    };
    list.push(entry);
    if (list.length > MAX_CHOICE_HISTORY_ENTRIES) {
      list.splice(0, list.length - MAX_CHOICE_HISTORY_ENTRIES);
    }
    all[record.caseId] = list;
    this.writeJson('history', all);
    return entry;
  }

  resetCase(caseId: string): void {
    if (!this.hasStorage()) {
      this.fallback.resetCase(caseId);
      return;
    }
    this.ensureMigrated();
    const progress = this.readJson<Record<string, PlayerProgressRecord>>(
      'progress',
      {},
      isRecordOfObjects,
    );
    delete progress[caseId];
    this.writeJson('progress', progress);

    const clues = this.readJson<Record<string, string[]>>('clues', {}, isRecordOfStringArrays);
    delete clues[caseId];
    this.writeJson('clues', clues);

    const clueTimestamps = this.readJson<Record<string, Record<string, number>>>(
      'clue_timestamps',
      {},
      isRecordOfObjects,
    );
    delete clueTimestamps[caseId];
    this.writeJson('clue_timestamps', clueTimestamps);

    const history = this.readJson<Record<string, ChoiceHistoryRecord[]>>(
      'history',
      {},
      isRecordOfHistoryArrays,
    );
    delete history[caseId];
    this.writeJson('history', history);
  }
}

function isRecordOfObjects<T extends Record<string, unknown>>(val: unknown): val is T {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isRecordOfStringArrays(val: unknown): val is Record<string, string[]> {
  if (!isRecordOfObjects(val)) return false;
  return Object.values(val).every(
    (entry) => Array.isArray(entry) && entry.every((item) => typeof item === 'string'),
  );
}

function isRecordOfHistoryArrays(val: unknown): val is Record<string, ChoiceHistoryRecord[]> {
  if (!isRecordOfObjects(val)) return false;
  return Object.values(val).every(
    (entry) =>
      Array.isArray(entry) &&
      entry.every(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as ChoiceHistoryRecord).caseId === 'string' &&
          typeof (item as ChoiceHistoryRecord).nodeId === 'string' &&
          typeof (item as ChoiceHistoryRecord).choiceId === 'string',
      ),
  );
}

export function createStorageAdapter(driver: StorageDriverType): StorageAdapter {
  return driver === 'inMemory'
    ? new InMemoryStorageAdapter()
    : new BrowserLocalStorageAdapter();
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  nodeId?: string;
}

export interface ValidationReport {
  valid: boolean;
  totalNodes: number;
  reachableNodes: string[];
  unreachableNodes: string[];
  reachableEndings: string[];
  issues: ValidationIssue[];
}

export function validateStoryGraph(caseData: CaseEntity): ValidationReport {
  const issues: ValidationIssue[] = [];
  const nodeMap = new Map<string, DialogueNodeEntity>();
  const endingMap = new Map<string, EndingEntity>();
  const clueMap = new Map<string, ClueEntity>();

  for (const node of caseData.nodes ?? []) {
    if (nodeMap.has(node.id)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_NODE_ID',
        message: `Duplicate node ID detected: "${node.id}".`,
        nodeId: node.id,
      });
    }
    nodeMap.set(node.id, node);
  }

  for (const ending of caseData.endings ?? []) {
    endingMap.set(ending.id, ending);
  }

  for (const clue of caseData.clues ?? []) {
    clueMap.set(clue.id, clue);
  }

  if (!caseData.startNodeId || !nodeMap.has(caseData.startNodeId)) {
    issues.push({
      severity: 'error',
      code: 'MISSING_START_NODE',
      message: `Start node "${caseData.startNodeId}" does not exist in nodes array.`,
    });
  }

  const reachableNodes = new Set<string>();
  const reachableEndings = new Set<string>();
  const unlockableClues = new Set<string>();
  const queue: string[] = [];

  if (caseData.startNodeId && nodeMap.has(caseData.startNodeId)) {
    queue.push(caseData.startNodeId);
    reachableNodes.add(caseData.startNodeId);
  }

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const node = nodeMap.get(currentId);
    if (!node) continue;

    if (node.autoUnlockClueId) {
      if (!clueMap.has(node.autoUnlockClueId)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_CLUE_ID',
          message: `Node "${node.id}" references undefined autoUnlockClueId "${node.autoUnlockClueId}".`,
          nodeId: node.id,
        });
      } else {
        unlockableClues.add(node.autoUnlockClueId);
      }
    }

    if (!node.choices || node.choices.length === 0) {
      issues.push({
        severity: 'error',
        code: 'DEAD_END_NODE',
        message: `Node "${node.id}" has zero outgoing choices or endings.`,
        nodeId: node.id,
      });
    }

    for (const choice of node.choices ?? []) {
      if (!choice.nextNodeId && !choice.endingId) {
        issues.push({
          severity: 'error',
          code: 'DANGLING_CHOICE',
          message: `Choice "${choice.id}" on node "${node.id}" has neither nextNodeId nor endingId.`,
          nodeId: node.id,
        });
      }
      if (choice.unlockClueId) {
        if (!clueMap.has(choice.unlockClueId)) {
          issues.push({
            severity: 'error',
            code: 'UNKNOWN_CLUE_ID',
            message: `Choice "${choice.id}" references undefined unlockClueId "${choice.unlockClueId}".`,
            nodeId: node.id,
          });
        } else {
          unlockableClues.add(choice.unlockClueId);
        }
      }
      if (choice.condition?.requiredClueId && !clueMap.has(choice.condition.requiredClueId)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_PREREQUISITE_CLUE',
          message: `Choice "${choice.id}" requires undefined clue "${choice.condition.requiredClueId}".`,
          nodeId: node.id,
        });
      }
      if (choice.nextNodeId) {
        if (!nodeMap.has(choice.nextNodeId)) {
          issues.push({
            severity: 'error',
            code: 'BROKEN_NODE_REFERENCE',
            message: `Choice "${choice.id}" on "${node.id}" points to missing node "${choice.nextNodeId}".`,
            nodeId: node.id,
          });
        } else if (!reachableNodes.has(choice.nextNodeId)) {
          reachableNodes.add(choice.nextNodeId);
          queue.push(choice.nextNodeId);
        }
      }
      if (choice.endingId) {
        if (!endingMap.has(choice.endingId)) {
          issues.push({
            severity: 'error',
            code: 'BROKEN_ENDING_REFERENCE',
            message: `Choice "${choice.id}" on "${node.id}" points to missing ending "${choice.endingId}".`,
            nodeId: node.id,
          });
        } else {
          reachableEndings.add(choice.endingId);
        }
      }
    }
  }

  const unreachableNodes = (caseData.nodes ?? [])
    .map((n) => n.id)
    .filter((id) => !reachableNodes.has(id));

  for (const orphan of unreachableNodes) {
    issues.push({
      severity: 'warning',
      code: 'UNREACHABLE_NODE',
      message: `Node "${orphan}" is unreachable from startNodeId "${caseData.startNodeId}".`,
      nodeId: orphan,
    });
  }

  for (const node of caseData.nodes ?? []) {
    for (const choice of node.choices ?? []) {
      if (
        choice.condition?.requiredClueId &&
        clueMap.has(choice.condition.requiredClueId) &&
        !unlockableClues.has(choice.condition.requiredClueId)
      ) {
        issues.push({
          severity: 'error',
          code: 'UNUNLOCKABLE_CLUE_GATE',
          message: `Choice "${choice.id}" requires clue "${choice.condition.requiredClueId}", which is never unlocked on any reachable path.`,
          nodeId: node.id,
        });
      }
    }
  }

  if (reachableEndings.size === 0) {
    issues.push({
      severity: 'error',
      code: 'NO_REACHABLE_ENDING',
      message: 'No terminal ending can be reached from the start node.',
    });
  }

  return {
    valid: issues.filter((i) => i.severity === 'error').length === 0,
    totalNodes: caseData.nodes?.length ?? 0,
    reachableNodes: Array.from(reachableNodes),
    unreachableNodes,
    reachableEndings: Array.from(reachableEndings),
    issues,
  };
}

export interface EvaluatedChoice {
  choice: ChoiceEntity;
  unlocked: boolean;
  lockReason?: string;
}

export interface TranscriptEntry {
  kind: 'node' | 'playerChoice' | 'clueUnlocked';
  id: string;
  speakerName?: string;
  speakerRole?: string;
  avatarUrl?: string;
  timestamp?: string;
  text: string;
  clueTitle?: string;
}

export type DialogueState =
  | {
      status: 'nodeActive';
      caseEntity: CaseEntity;
      currentNode: DialogueNodeEntity;
      transcript: TranscriptEntry[];
      unlockedClues: ClueEntity[];
      unlockedClueTimeline: UnlockedClueEvent[];
      availableChoices: EvaluatedChoice[];
      choiceHistory: ChoiceHistoryRecord[];
    }
  | {
      status: 'endingReached';
      caseEntity: CaseEntity;
      ending: EndingEntity;
      transcript: TranscriptEntry[];
      unlockedClues: ClueEntity[];
      unlockedClueTimeline: UnlockedClueEvent[];
      choiceHistory: ChoiceHistoryRecord[];
    };

export function evaluateChoices(
  node: DialogueNodeEntity,
  unlockedClueIds: Set<string>,
): EvaluatedChoice[] {
  return node.choices.map((choice) => {
    if (!choice.condition) {
      return { choice, unlocked: true };
    }
    const hasClue = unlockedClueIds.has(choice.condition.requiredClueId);
    return {
      choice,
      unlocked: hasClue,
      lockReason: hasClue ? undefined : choice.condition.lockReason,
    };
  });
}

export function buildTranscriptFromHistory(
  caseEntity: CaseEntity,
  history: ChoiceHistoryRecord[],
  currentNodeId: string,
): TranscriptEntry[] {
  const nodeMap = new Map(caseEntity.nodes.map((n) => [n.id, n]));
  const clueMap = new Map(caseEntity.clues.map((c) => [c.id, c]));
  const entries: TranscriptEntry[] = [];

  const startNode = nodeMap.get(caseEntity.startNodeId);
  if (history.length === 0 && startNode) {
    entries.push({
      kind: 'node',
      id: `node_${startNode.id}_0`,
      speakerName: startNode.speakerName,
      speakerRole: startNode.speakerRole,
      avatarUrl: startNode.avatarUrl,
      timestamp: startNode.timestamp,
      text: startNode.text,
    });
    return entries;
  }

  for (let i = 0; i < history.length; i++) {
    const record = history[i];
    const originNode = nodeMap.get(record.nodeId);
    if (originNode) {
      entries.push({
        kind: 'node',
        id: `node_${originNode.id}_${i}`,
        speakerName: originNode.speakerName,
        speakerRole: originNode.speakerRole,
        avatarUrl: originNode.avatarUrl,
        timestamp: originNode.timestamp,
        text: originNode.text,
      });
      entries.push({
        kind: 'playerChoice',
        id: `choice_${record.choiceId}_${i}`,
        text: record.choiceLabel,
      });
      const selectedChoice = originNode.choices.find((c) => c.id === record.choiceId);
      if (selectedChoice?.unlockClueId) {
        const clue = clueMap.get(selectedChoice.unlockClueId);
        if (clue) {
          entries.push({
            kind: 'clueUnlocked',
            id: `clue_${clue.id}_${i}`,
            clueTitle: clue.title,
            text: clue.summary,
          });
        }
      }
    }
  }

  const activeNode = nodeMap.get(currentNodeId);
  if (activeNode) {
    entries.push({
      kind: 'node',
      id: `node_${activeNode.id}_active`,
      speakerName: activeNode.speakerName,
      speakerRole: activeNode.speakerRole,
      avatarUrl: activeNode.avatarUrl,
      timestamp: activeNode.timestamp,
      text: activeNode.text,
    });
  }

  return entries;
}

export class DialogueCubit {
  public readonly unlockedCluesTable: TrackedUnlockedCluesTable;
  public readonly clueManager: ClueManager;

  constructor(private readonly storage: StorageAdapter) {
    this.unlockedCluesTable = new TrackedUnlockedCluesTable(storage);
    this.clueManager = new ClueManager(this.unlockedCluesTable);
  }

  loadCase(caseEntity: CaseEntity): DialogueState {
    const validation = validateStoryGraph(caseEntity);
    if (!validation.valid) {
      throw new Error(
        `Story validation failed for ${caseEntity.id}: ${validation.issues[0]?.message ?? 'Invalid graph'}`,
      );
    }

    const saved = this.storage.getProgress(caseEntity.id);
    const history = this.storage.getChoiceHistory(caseEntity.id);

    if (saved?.endingId) {
      const ending = caseEntity.endings.find((e) => e.id === saved.endingId);
      if (ending) {
        return {
          status: 'endingReached',
          caseEntity,
          ending,
          transcript: buildTranscriptFromHistory(caseEntity, history, ''),
          unlockedClues: this.clueManager.getUnlockedClues(caseEntity),
          unlockedClueTimeline: this.clueManager.buildDiscoveryTimeline(caseEntity, history),
          choiceHistory: history,
        };
      }
    }

    const activeNodeId =
      saved?.currentNodeId && caseEntity.nodes.some((n) => n.id === saved.currentNodeId)
        ? saved.currentNodeId
        : caseEntity.startNodeId;

    const currentNode = caseEntity.nodes.find((n) => n.id === activeNodeId)!;
    if (currentNode.autoUnlockClueId) {
      this.clueManager.unlockClue(caseEntity, currentNode.autoUnlockClueId);
    }

    if (!saved) {
      this.storage.saveProgress({
        caseId: caseEntity.id,
        currentNodeId: currentNode.id,
        updatedAt: Date.now(),
      });
    }

    const evaluatedChoices = this.clueManager.evaluateNodeChoices(caseEntity.id, currentNode);

    return {
      status: 'nodeActive',
      caseEntity,
      currentNode,
      transcript: buildTranscriptFromHistory(caseEntity, history, currentNode.id),
      unlockedClues: this.clueManager.getUnlockedClues(caseEntity),
      unlockedClueTimeline: this.clueManager.buildDiscoveryTimeline(caseEntity, history),
      availableChoices: evaluatedChoices.map((e) => ({
        choice: e.choice,
        unlocked: e.unlocked,
        lockReason: e.lockReason,
      })),
      choiceHistory: history,
    };
  }

  selectChoice(caseEntity: CaseEntity, choiceId: string): {
    state: DialogueState;
    newlyUnlockedClue?: ClueEntity;
    selectedChoice: ChoiceEntity;
  } {
    const current = this.loadCase(caseEntity);
    if (current.status !== 'nodeActive') {
      throw new Error('Cannot select a choice after an ending has been reached.');
    }

    const gateChecks = this.clueManager.evaluateNodeChoices(
      caseEntity.id,
      current.currentNode,
    );
    const gate = gateChecks.find((e) => e.choice.id === choiceId);
    if (!gate) {
      throw new Error(`Choice "${choiceId}" does not exist on node "${current.currentNode.id}".`);
    }
    if (!gate.unlocked || !this.clueManager.isChoiceEnabled(caseEntity.id, gate.choice)) {
      const clueDetail = gate.missingClueId ? ` (missing clue: ${gate.missingClueId})` : '';
      throw new Error(
        gate.lockReason ? `${gate.lockReason}${clueDetail}` : `Choice prerequisite is unmet${clueDetail}.`,
      );
    }

    const choice = gate.choice;
    const now = Date.now();
    const runCommit = () => {
      this.storage.appendChoiceHistory({
        caseId: caseEntity.id,
        nodeId: current.currentNode.id,
        choiceId: choice.id,
        choiceLabel: choice.label,
        chosenAt: now,
      });

      let newlyUnlockedClue: ClueEntity | undefined;
      if (choice.unlockClueId) {
        newlyUnlockedClue = this.clueManager.unlockClue(caseEntity, choice.unlockClueId, now);
      }

      if (choice.endingId) {
        this.storage.saveProgress({
          caseId: caseEntity.id,
          currentNodeId: current.currentNode.id,
          endingId: choice.endingId,
          updatedAt: now,
        });
      } else if (choice.nextNodeId) {
        this.storage.saveProgress({
          caseId: caseEntity.id,
          currentNodeId: choice.nextNodeId,
          updatedAt: now,
        });
      }
      return newlyUnlockedClue;
    };

    const newlyUnlockedClue = this.storage.runAtomicTransaction
      ? this.storage.runAtomicTransaction(runCommit)
      : runCommit();

    return {
      state: this.loadCase(caseEntity),
      newlyUnlockedClue,
      selectedChoice: choice,
    };
  }

  resetCase(caseEntity: CaseEntity): DialogueState {
    this.storage.resetCase(caseEntity.id);
    return this.loadCase(caseEntity);
  }
}
