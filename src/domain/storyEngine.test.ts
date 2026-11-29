import test from 'node:test';
import assert from 'node:assert/strict';
import { STORY_CASES } from './blueprintData';
import {
  DialogueCubit,
  InMemoryStorageAdapter,
  validateStoryGraph,
} from './storyEngine';

test('validateStoryGraph validates both bundled cases with zero errors', () => {
  for (const c of STORY_CASES) {
    const report = validateStoryGraph(c);
    assert.equal(report.valid, true, `Expected ${c.id} to be valid`);
    assert.equal(report.unreachableNodes.length, 0);
    assert.ok(report.reachableEndings.length >= 1);
  }
});

test('validateStoryGraph catches broken node reference and unreachable node', () => {
  const broken = structuredClone(STORY_CASES[0]);
  broken.nodes[0].choices[0].nextNodeId = 'non_existent_node';
  broken.nodes.push({
    id: 'orphan_node',
    speakerName: 'Ghost',
    speakerRole: 'Test',
    avatarUrl: '',
    timestamp: '00:00',
    text: 'Orphan',
    choices: [{ id: 'c_end', label: 'End', endingId: 'ending_audit_exposed' }],
  });

  const report = validateStoryGraph(broken);
  assert.equal(report.valid, false);
  assert.ok(report.issues.some((i) => i.code === 'BROKEN_NODE_REFERENCE'));
  assert.ok(report.unreachableNodes.includes('orphan_node'));
});

test('DialogueCubit enforces clue prerequisites and unlocks gated choices', () => {
  const storage = new InMemoryStorageAdapter();
  const cubit = new DialogueCubit(storage);
  const case001 = STORY_CASES[0];

  const initial = cubit.loadCase(case001);
  assert.equal(initial.status, 'nodeActive');
  if (initial.status !== 'nodeActive') return;
  assert.equal(initial.currentNode.id, 'node_01_briefing');

  // Confront Soren directly without clue_ledger_checksum
  const step1 = cubit.selectChoice(case001, 'ch_confront_soren_direct');
  assert.equal(step1.state.status, 'nodeActive');
  if (step1.state.status !== 'nodeActive') return;
  assert.equal(step1.state.currentNode.id, 'node_03_soren_annex');

  const gated = step1.state.availableChoices.find(
    (c) => c.choice.id === 'ch_present_checksum_early',
  );
  assert.ok(gated);
  assert.equal(gated.unlocked, false);
  assert.throws(() => cubit.selectChoice(case001, 'ch_present_checksum_early'));

  // Pull back to Elena to unlock clue_ledger_checksum
  const step2 = cubit.selectChoice(case001, 'ch_back_to_elena');
  assert.ok(step2.newlyUnlockedClue);
  assert.equal(step2.newlyUnlockedClue?.id, 'clue_ledger_checksum');

  // Verify persisted clue survives fresh DialogueCubit instance using same adapter
  const restoredCubit = new DialogueCubit(storage);
  const restored = restoredCubit.loadCase(case001);
  assert.equal(restored.status, 'nodeActive');
  if (restored.status !== 'nodeActive') return;
  assert.ok(restored.unlockedClues.some((c) => c.id === 'clue_ledger_checksum'));
});

test('DialogueCubit transitions cleanly to endingReached and resets cleanly', () => {
  const storage = new InMemoryStorageAdapter();
  const cubit = new DialogueCubit(storage);
  const case001 = STORY_CASES[0];

  cubit.selectChoice(case001, 'ch_question_elena');
  cubit.selectChoice(case001, 'ch_press_soren_checksum');
  const endStep = cubit.selectChoice(case001, 'ch_seal_l5_audit');

  assert.equal(endStep.state.status, 'endingReached');
  if (endStep.state.status === 'endingReached') {
    assert.equal(endStep.state.ending.id, 'ending_audit_exposed');
    assert.equal(endStep.state.choiceHistory.length, 3);
  }

  const resetState = cubit.resetCase(case001);
  assert.equal(resetState.status, 'nodeActive');
  if (resetState.status === 'nodeActive') {
    assert.equal(resetState.currentNode.id, case001.startNodeId);
    assert.equal(resetState.unlockedClues.length, 0);
  }
});
