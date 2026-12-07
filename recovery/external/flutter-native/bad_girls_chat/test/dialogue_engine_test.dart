import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:bad_girls_chat/features/dialogue/application/dialogue_engine.dart';
import 'package:bad_girls_chat/features/dialogue/data/adapters/memory_storage_adapter.dart';
import 'package:bad_girls_chat/features/dialogue/domain/entities/dialogue_node_entity.dart';

Map<String, dynamic> _bundle(String id) => json.decode(
      '{"case":{"id":"$id","title":"T","subtitle":"T","synopsis":"T",'
      '"entryNodeId":"n0","orderIndex":1},'
      '"clues":[{"id":"k1","caseId":"$id","title":"K","body":"B"}],'
      '"nodes":['
      '{"id":"n0","caseId":"$id","kind":"narrator","speaker":"N","text":"start",'
      '"choices":[{"id":"e0","text":"go","targetNodeId":"n1"}]},'
      '{"id":"n1","caseId":"$id","kind":"terminal","speaker":"N",'
      '"text":"end","grantsClueIds":["k1"],"isTerminal":true}]}',
    ) as Map<String, dynamic>;

DialogueEngine _engine(Map<String, dynamic> bundle) => DialogueEngine(
      graph: MemoryStoryGraphRepository.fromJsonBundles([bundle]),
      progress: MemoryProgressRepository(),
    );

void main() {
  test('applyChoice advances, grants clue, reaches terminal', () async {
    final engine = _engine(_bundle('t'));
    var session = await engine.openSession('t');
    expect(session.currentNode.id, 'n0');
    session = await engine.applyChoice(session, 'e0');
    expect(session.currentNode.id, 'n1');
    expect(session.heldClueIds, contains('k1'));
    expect(session.currentNode.isTerminal, isTrue);
  });

  test('gated choice is fail-closed without evidence', () async {
    final bundle = _bundle('t');
    (bundle['nodes'] as List).add({
      'id': 'n2', 'caseId': 't', 'kind': 'terminal', 'speaker': 'N',
      'text': 'secret', 'isTerminal': true,
    });
    ((bundle['nodes'][0] as Map)['choices'] as List).add({
      'id': 'e1', 'text': 'secret path', 'targetNodeId': 'n2',
      'requiresClueIds': ['k9'],
    });
    final session = await _engine(bundle).openSession('t');
    expect(
      () => _engine(bundle).applyChoice(session, 'e1'),
      throwsA(isA<StateError>()),
    );
  });

  test('validateLoadedGraph proves reachability and terminal endings', () async {
    final engine = _engine(_bundle('t'));
    final graph = await MemoryStoryGraphRepository.fromJsonBundles([_bundle('t')])
        .loadCaseGraph('t');
    final report = engine.validateLoadedGraph('t', 'n0', graph);
    expect(report.isSound, isTrue);
    expect(report.nodeCount, 2);
    expect(report.terminalCount, 1);
  });

  test('validateLoadedGraph flags unreachable nodes and dangling edges', () {
    final engine = _engine(_bundle('t'));
    final orphan = DialogueNodeEntity.fromJson(const {
      'id': 'lonely', 'caseId': 't', 'kind': 'narrator',
      'speaker': 'N', 'text': 'nobody visits me',
    });
    final broken = DialogueNodeEntity.fromJson(const {
      'id': 'n0', 'caseId': 't', 'kind': 'narrator', 'speaker': 'N',
      'text': 'start',
      'choices': [
        {'id': 'e0', 'text': 'go', 'targetNodeId': 'void'},
      ],
    });
    final report = engine.validateLoadedGraph(
        't', 'n0', {'n0': broken, 'lonely': orphan});
    expect(report.isSound, isFalse);
    expect(report.unreachableCount, 1);
    expect(report.danglingEdgeCount, 1);
  });
}
