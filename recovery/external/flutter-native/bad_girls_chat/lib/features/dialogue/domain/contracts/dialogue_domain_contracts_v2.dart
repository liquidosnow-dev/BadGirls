import '../entities/case_entity.dart';
import '../entities/clue_entity.dart';
import '../entities/dialogue_node_entity.dart';
import '../entities/choice_entity.dart';

/// Result of a single graph-traversal validation pass.
class GraphValidationReport {
  final int nodeCount;
  final int terminalCount;
  final int unreachableCount;
  final int danglingEdgeCount;
  final List<String> diagnostics;

  const GraphValidationReport({
    required this.nodeCount,
    required this.terminalCount,
    required this.unreachableCount,
    required this.danglingEdgeCount,
    required this.diagnostics,
  });

  bool get isSound =>
      terminalCount > 0 && unreachableCount == 0 && danglingEdgeCount == 0;
}

/// Story graph source of truth. Presentation never touches this directly —
/// it flows through the application layer (DialogueEngine) only.
abstract class StoryGraphRepository {
  Future<List<CaseEntity>> loadCases();
  Future<Map<String, DialogueNodeEntity>> loadCaseGraph(String caseId);
  Future<List<ClueEntity>> loadClues(String caseId);
  Future<GraphValidationReport> validateGraph(String caseId);
}

/// Player progress persistence (Drift SQLite in production, in-memory in tests).
abstract class ProgressRepository {
  Future<String?> currentNodeId(String caseId);
  Future<void> saveNodePosition(String caseId, String nodeId);
  Future<Set<String>> unlockedClueIds(String caseId);
  Future<void> unlockClue(String caseId, String clueId, int turn);
  Future<void> recordChoice(
      String caseId, ChoiceEntity choice, String fromNodeId, int turn);
  Future<List<RecordedChoice>> choiceHistory(String caseId);
  Future<void> resetCase(String caseId);
}

class RecordedChoice {
  final String choiceId;
  final String fromNodeId;
  final int turn;
  const RecordedChoice(this.choiceId, this.fromNodeId, this.turn);
}

/// Append-only, cryptographically attested audit ledger (L0..L5 lifecycle).
abstract class AttestationLedgerRepository {
  Future<void> append(Map<String, Object?> event);
  Future<String> currentMerkleRootHex();
}
