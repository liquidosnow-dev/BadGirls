import '../domain/entities/case_entity.dart';
import '../domain/entities/clue_entity.dart';
import '../domain/entities/dialogue_node_entity.dart';
import '../domain/entities/choice_entity.dart';
import '../domain/contracts/dialogue_domain_contracts_v2.dart';

/// Pure application-layer engine. Owns graph traversal, clue granting,
/// and cycle-safe recursive DFS validation. No Flutter, no persistence imports.
class DialogueEngine {
  final StoryGraphRepository _graph;
  final ProgressRepository _progress;

  DialogueEngine({required StoryGraphRepository graph, required ProgressRepository progress})
      : _graph = graph,
        _progress = progress;

  Future<List<CaseEntity>> listCases() => _graph.loadCases();

  /// Resume or bootstrap a session for [caseId].
  Future<DialogueSession> openSession(String caseId) async {
    final nodes = await _graph.loadCaseGraph(caseId);
    if (nodes.isEmpty) {
      throw StateError('BLOCKED: case $caseId has an empty graph.');
    }
    final cases = await _graph.loadCases();
    final entry = cases
        .firstWhere((c) => c.id == caseId,
            orElse: () => throw StateError('BLOCKED: unknown case $caseId'))
        .entryNodeId;
    final current = await _progress.currentNodeId(caseId);
    final startId = (current != null && nodes.containsKey(current)) ? current : entry;
    if (!nodes.containsKey(startId)) {
      throw StateError('BLOCKED: entry node $startId missing from graph $caseId');
    }
    final clues = await _graph.loadClues(caseId);
    final held = await _progress.unlockedClueIds(caseId);
    return DialogueSession(
      caseId: caseId,
      nodes: nodes,
      clues: clues,
      heldClueIds: held,
      currentNodeId: startId,
      turn: await _progress.choiceHistory(caseId).then((h) => h.length),
    );
  }

  /// Apply [choiceId] at the current node: verify gating, persist, advance.
  Future<DialogueSession> applyChoice(DialogueSession session, String choiceId) async {
    final node = session.currentNode;
    final choice = node.choices.where((c) => c.id == choiceId).firstOrNull;
    if (choice == null) {
      throw StateError('BLOCKED: choice $choiceId not present at node ${node.id}');
    }
    if (!choice.isAvailable(session.heldClueIds)) {
      throw StateError('BLOCKED: choice $choiceId gated by missing evidence');
    }
    if (!session.nodes.containsKey(choice.targetNodeId)) {
      throw StateError('BLOCKED: dangling edge ${choice.id} -> ${choice.targetNodeId}');
    }

    final nextTurn = session.turn + 1;
    await _progress.recordChoice(session.caseId, choice, node.id, nextTurn);

    var held = session.heldClueIds;
    final target = session.nodes[choice.targetNodeId]!;
    for (final clueId in target.grantsClueIds) {
      if (!held.contains(clueId)) {
        await _progress.unlockClue(session.caseId, clueId, nextTurn);
        held = {...held, clueId};
      }
    }
    await _progress.saveNodePosition(session.caseId, target.id);

    return session.copyWith(currentNodeId: target.id, heldClueIds: held, turn: nextTurn);
  }

  /// Recursive, cycle-safe depth-first traversal proving every node is
  /// reachable from the entry and at least one terminal ending exists.
  GraphValidationReport validateLoadedGraph(
      String caseId, String entryNodeId, Map<String, DialogueNodeEntity> nodes) {
    final diagnostics = <String>[];
    final visited = <String>{};
    var terminalCount = 0;

    void dfs(String nodeId, List<String> stack) {
      if (stack.contains(nodeId)) {
        diagnostics.add('CYCLE: ${stack.join(" -> ")} -> $nodeId');
        return;
      }
      if (visited.contains(nodeId)) return;
      final node = nodes[nodeId];
      if (node == null) {
        diagnostics.add('DANGLING: $nodeId referenced but undefined');
        return;
      }
      visited.add(nodeId);
      if (node.isTerminal) terminalCount++;
      for (final c in node.choices) {
        dfs(c.targetNodeId, [...stack, nodeId]);
      }
    }

    dfs(entryNodeId, const []);

    final unreachable =
        nodes.keys.where((id) => !visited.contains(id)).toList(growable: false);
    for (final id in unreachable) {
      diagnostics.add('UNREACHABLE: $id cannot be reached from $entryNodeId');
    }
    final dangling = nodes.values
        .expand((n) => n.choices)
        .where((c) => !nodes.containsKey(c.targetNodeId))
        .length;

    return GraphValidationReport(
      nodeCount: nodes.length,
      terminalCount: terminalCount,
      unreachableCount: unreachable.length,
      danglingEdgeCount: dangling,
      diagnostics: diagnostics,
    );
  }
}

class DialogueSession {
  final String caseId;
  final Map<String, DialogueNodeEntity> nodes;
  final List<ClueEntity> clues;
  final Set<String> heldClueIds;
  final String currentNodeId;
  final int turn;

  DialogueSession({
    required this.caseId,
    required this.nodes,
    required this.clues,
    required this.heldClueIds,
    required this.currentNodeId,
    required this.turn,
  });

  DialogueNodeEntity get currentNode {
    final n = nodes[currentNodeId];
    if (n == null) throw StateError('BLOCKED: node $currentNodeId absent');
    return n;
  }

  List<ChoiceEntity> get availableChoices => currentNode.availableChoices(heldClueIds);

  DialogueSession copyWith({
    Set<String>? heldClueIds,
    String? currentNodeId,
    int? turn,
  }) =>
      DialogueSession(
        caseId: caseId,
        nodes: nodes,
        clues: clues,
        heldClueIds: heldClueIds ?? this.heldClueIds,
        currentNodeId: currentNodeId ?? this.currentNodeId,
        turn: turn ?? this.turn,
      );
}
