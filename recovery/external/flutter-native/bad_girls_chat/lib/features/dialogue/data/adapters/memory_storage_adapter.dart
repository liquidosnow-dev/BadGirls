import '../../domain/entities/case_entity.dart';
import '../../domain/entities/clue_entity.dart';
import '../../domain/entities/dialogue_node_entity.dart';
import '../../domain/entities/choice_entity.dart';
import '../../domain/contracts/dialogue_domain_contracts_v2.dart';

/// Zero-disk progress driver: fully functional, process-local, deterministic.
/// Used by the verification harness and unit tests; production swaps in the
/// Drift adapter without touching domain or presentation layers.
class MemoryProgressRepository implements ProgressRepository {
  final Map<String, String> _positions = {};
  final Map<String, Set<String>> _clues = {};
  final Map<String, List<RecordedChoice>> _history = {};

  @override
  Future<String?> currentNodeId(String caseId) async => _positions[caseId];

  @override
  Future<void> saveNodePosition(String caseId, String nodeId) async {
    _positions[caseId] = nodeId;
  }

  @override
  Future<Set<String>> unlockedClueIds(String caseId) async =>
      Set.unmodifiable(_clues[caseId] ?? const <String>{});

  @override
  Future<void> unlockClue(String caseId, String clueId, int turn) async {
    _clues.putIfAbsent(caseId, () => <String>{}).add(clueId);
  }

  @override
  Future<void> recordChoice(
      String caseId, ChoiceEntity choice, String fromNodeId, int turn) async {
    _history.putIfAbsent(caseId, () => []).add(
          RecordedChoice(choice.id, fromNodeId, turn),
        );
  }

  @override
  Future<List<RecordedChoice>> choiceHistory(String caseId) async =>
      List.unmodifiable(_history[caseId] ?? const []);

  @override
  Future<void> resetCase(String caseId) async {
    _positions.remove(caseId);
    _clues.remove(caseId);
    _history.remove(caseId);
  }
}

/// In-memory story graph source seeded from parsed JSON bundles.
class MemoryStoryGraphRepository implements StoryGraphRepository {
  final Map<String, CaseEntity> _cases;
  final Map<String, Map<String, DialogueNodeEntity>> _graphs;
  final Map<String, List<ClueEntity>> _clues;

  MemoryStoryGraphRepository._(this._cases, this._graphs, this._clues);

  static MemoryStoryGraphRepository fromJsonBundles(
      List<Map<String, dynamic>> bundles) {
    final cases = <String, CaseEntity>{};
    final graphs = <String, Map<String, DialogueNodeEntity>>{};
    final clues = <String, List<ClueEntity>>{};
    for (final b in bundles) {
      final c = CaseEntity.fromJson(b['case'] as Map<String, dynamic>);
      cases[c.id] = c;
      clues[c.id] = (b['clues'] as List<dynamic>)
          .map((e) => ClueEntity.fromJson(e as Map<String, dynamic>))
          .toList();
      graphs[c.id] = {
        for (final n in (b['nodes'] as List<dynamic>))
          (n as Map<String, dynamic>)['id'] as String:
              DialogueNodeEntity.fromJson(n)
      };
    }
    return MemoryStoryGraphRepository._(cases, graphs, clues);
  }

  @override
  Future<List<CaseEntity>> loadCases() async =>
      _cases.values.toList()
        ..sort((a, b) => a.orderIndex.compareTo(b.orderIndex));

  @override
  Future<Map<String, DialogueNodeEntity>> loadCaseGraph(String caseId) async =>
      Map.unmodifiable(_graphs[caseId] ?? const {});

  @override
  Future<List<ClueEntity>> loadClues(String caseId) async =>
      List.unmodifiable(_clues[caseId] ?? const []);

  @override
  Future<GraphValidationReport> validateGraph(String caseId) async {
    final entry = _cases[caseId]?.entryNodeId;
    final nodes = _graphs[caseId] ?? const {};
    if (entry == null || nodes.isEmpty) {
      return const GraphValidationReport(
        nodeCount: 0,
        terminalCount: 0,
        unreachableCount: 0,
        danglingEdgeCount: 0,
        diagnostics: ['EMPTY: case missing or graph empty'],
      );
    }
    final visited = <String>{};
    final diagnostics = <String>[];
    var terminals = 0;

    void dfs(String id, List<String> stack) {
      if (stack.contains(id)) {
        diagnostics.add('CYCLE: ${stack.join(" -> ")} -> $id');
        return;
      }
      if (visited.contains(id)) return;
      final node = nodes[id];
      if (node == null) {
        diagnostics.add('DANGLING: $id referenced but undefined');
        return;
      }
      visited.add(id);
      if (node.isTerminal) terminals++;
      for (final ch in node.choices) {
        dfs(ch.targetNodeId, [...stack, id]);
      }
    }

    dfs(entry, const []);
    final unreachable = nodes.keys.where((k) => !visited.contains(k)).length;
    final dangling = nodes.values
        .expand((n) => n.choices)
        .where((c) => !nodes.containsKey(c.targetNodeId))
        .length;
    return GraphValidationReport(
      nodeCount: nodes.length,
      terminalCount: terminals,
      unreachableCount: unreachable,
      danglingEdgeCount: dangling,
      diagnostics: diagnostics,
    );
  }
}
