import test from 'node:test';
import assert from 'node:assert/strict';
import { STORY_CASES } from './blueprintData';
import { ClueManager } from './clueManager';
import { InMemoryStorageAdapter } from './storyEngine';

test('ClueManager unlocks clues in UnlockedCluesTable and gates dependent choices', () => {
  const storage = new InMemoryStorageAdapter();
  const clueManager = new ClueManager(storage);
  const case001 = STORY_CASES[0];
  const sorenNode = case001.nodes.find((n) => n.id === 'node_03_soren_annex')!;

  const initialChecks = clueManager.evaluateNodeChoices(case001.id, sorenNode);
  const gatedBefore = initialChecks.find(
    (c) => c.choice.id === 'ch_present_checksum_early',
  );
  assert.ok(gatedBefore);
  assert.equal(gatedBefore.unlocked, false);
  assert.equal(gatedBefore.missingClueId, 'clue_ledger_checksum');

  const unlocked = clueManager.unlockClue(case001, 'clue_ledger_checksum');
  assert.equal(unlocked?.id, 'clue_ledger_checksum');
  // Idempotent duplicate unlock returns undefined
  assert.equal(clueManager.unlockClue(case001, 'clue_ledger_checksum'), undefined);

  const afterChecks = clueManager.evaluateNodeChoices(case001.id, sorenNode);
  const gatedAfter = afterChecks.find(
    (c) => c.choice.id === 'ch_present_checksum_early',
  );
  assert.equal(gatedAfter?.unlocked, true);
  assert.equal(gatedAfter?.missingClueId, undefined);

  const rows = clueManager.table.getRows(case001.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].clueId, 'clue_ledger_checksum');
  assert.ok(rows[0].unlockedAt > 0);
});

test('ClueManager maps chronological discovery timeline and supports keyword search over unlocked clues', () => {
  const storage = new InMemoryStorageAdapter();
  const clueManager = new ClueManager(storage);
  const case001 = STORY_CASES[0];

  // Unlock in a specific chronological order with explicit timestamps
  clueManager.unlockClue(case001, 'clue_ledger_checksum', 1_700_000_010_000);
  clueManager.unlockClue(case001, 'clue_brass_cipher', 1_700_000_005_000);

  const timeline = clueManager.buildDiscoveryTimeline(case001);
  assert.equal(timeline.length, 2);
  // Sorted chronologically by unlockedAt: brass cipher first, then checksum
  assert.equal(timeline[0].order, 1);
  assert.equal(timeline[0].clue.id, 'clue_brass_cipher');
  assert.equal(timeline[1].order, 2);
  assert.equal(timeline[1].clue.id, 'clue_ledger_checksum');

  // Search only matches unlocked clues (clue_vault_manifest is still locked!)
  const manifestHits = clueManager.searchUnlockedClues(case001, 'manifest');
  assert.equal(manifestHits.length, 0);

  // Multi-word keyword search matches unlocked clues & populates matchedKeywords
  const jcsHits = clueManager.searchUnlockedClues(case001, 'jcs soren');
  assert.equal(jcsHits.length, 1);
  assert.equal(jcsHits[0].clue.id, 'clue_ledger_checksum');
  assert.ok(jcsHits[0].matchedKeywords.includes('jcs'));
  assert.ok(jcsHits[0].matchedKeywords.includes('soren'));

  // Category filter narrows unlocked results cleanly
  const physicalHits = clueManager.searchUnlockedClues(case001, '', { category: 'Physical' });
  assert.equal(physicalHits.length, 1);
  assert.equal(physicalHits[0].clue.id, 'clue_brass_cipher');

  // Inverted full-text index contains unlocked postings and excludes locked clues
  const fullIndex = clueManager.buildFullTextIndex(case001);
  assert.equal(fullIndex.postings.get('brass')?.has('clue_brass_cipher'), true);
  assert.equal(fullIndex.postings.get('manifest'), undefined);

  // Highlight ranges match exact substring offsets in title and summary
  const cipherHits = clueManager.searchUnlockedClues(case001, 'cipher 0x01');
  assert.equal(cipherHits.length, 1);
  assert.ok(cipherHits[0].titleHighlights.length >= 1);
  const titleHighlightedSlice = cipherHits[0].clue.title.slice(
    cipherHits[0].titleHighlights[0].start,
    cipherHits[0].titleHighlights[0].end,
  );
  assert.equal(titleHighlightedSlice.toLowerCase(), 'cipher');
  assert.ok(cipherHits[0].summaryHighlights.length >= 1);

  // searchClues(query) searches unlocked clue titles & descriptions case-insensitively
  const simpleMatches = clueManager.searchClues('BRASS');
  assert.equal(simpleMatches.length, 1);
  assert.equal(simpleMatches[0].id, 'clue_brass_cipher');

  // Matches summary/description text across unlocked clues only
  const descriptionMatches = clueManager.searchClues('Lockdown');
  assert.equal(descriptionMatches.length, 1);
  assert.equal(descriptionMatches[0].id, 'clue_ledger_checksum');

  // Empty query returns all unlocked ClueEntity objects; locked clues remain excluded
  assert.equal(clueManager.searchClues('').length, 2);
  assert.equal(clueManager.searchClues('GGUF weight shard').length, 0);
});
