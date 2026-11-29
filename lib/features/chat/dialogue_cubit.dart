import 'package:flutter_bloc/flutter_bloc.dart';

class ChoiceCondition {
  final String? requiredClueId;
  const ChoiceCondition({this.requiredClueId});
}

class ChoiceEntity {
  final String id;
  final String label;
  final String targetNodeId;
  final ChoiceCondition? condition;

  const ChoiceEntity({
    required this.id,
    required this.label,
    required this.targetNodeId,
    this.condition,
  });
}

class DialogueNodeEntity {
  final String id;
  final String speaker;
  final String text;
  final String? unlocksClueId;
  final String? endingId;
  final List<ChoiceEntity> choices;

  const DialogueNodeEntity({
    required this.id,
    required this.speaker,
    required this.text,
    this.unlocksClueId,
    this.endingId,
    this.choices = const [],
  });
}

class CaseEntity {
  final String id;
  final String title;
  final String entryNodeId;
  final Map<String, DialogueNodeEntity> nodes;

  const CaseEntity({
    required this.id,
    required this.title,
    required this.entryNodeId,
    required this.nodes,
  });
}

sealed class DialogueState {
  const DialogueState();
}

class DialogueInitial extends DialogueState {
  const DialogueInitial();
}

class DialogueNodeActive extends DialogueState {
  final CaseEntity activeCase;
  final DialogueNodeEntity node;
  final Set<String> unlockedClueIds;
  final List<ChoiceEntity> evaluatedChoices;

  const DialogueNodeActive({
    required this.activeCase,
    required this.node,
    required this.unlockedClueIds,
    required this.evaluatedChoices,
  });

  bool isChoiceEnabled(ChoiceEntity choice) {
    final req = choice.condition?.requiredClueId;
    return req == null || unlockedClueIds.contains(req);
  }
}

class DialogueEndingReached extends DialogueState {
  final CaseEntity activeCase;
  final DialogueNodeEntity terminalNode;
  final String endingId;
  final Set<String> unlockedClueIds;

  const DialogueEndingReached({
    required this.activeCase,
    required this.terminalNode,
    required this.endingId,
    required this.unlockedClueIds,
  });
}

class DialogueCubit extends Cubit<DialogueState> {
  final Future<Set<String>> Function(String caseId) loadUnlockedClues;
  final Future<void> Function(String caseId, String clueId) persistClueUnlock;
  final Future<void> Function(String caseId, String nodeId, String? endingId) persistProgress;

  DialogueCubit({
    required this.loadUnlockedClues,
    required this.persistClueUnlock,
    required this.persistProgress,
  }) : super(const DialogueInitial());

  Future<void> startCase(CaseEntity storyCase, {String? resumeNodeId}) async {
    final unlocked = Set<String>.from(await loadUnlockedClues(storyCase.id));
    final targetId = resumeNodeId ?? storyCase.entryNodeId;
    await _transitionTo(storyCase, targetId, unlocked);
  }

  Future<void> selectChoice(ChoiceEntity choice) async {
    final current = state;
    if (current is! DialogueNodeActive) return;
    if (!current.isChoiceEnabled(choice)) {
      throw StateError('Choice ${choice.id} is locked; missing required clue.');
    }
    await _transitionTo(current.activeCase, choice.targetNodeId, current.unlockedClueIds);
  }

  Future<void> _transitionTo(
    CaseEntity storyCase,
    String nodeId,
    Set<String> unlockedClues,
  ) async {
    final node = storyCase.nodes[nodeId];
    if (node == null) {
      throw StateError('Missing dialogue node: $nodeId in case ${storyCase.id}');
    }

    final updatedClues = Set<String>.from(unlockedClues);
    if (node.unlocksClueId != null && updatedClues.add(node.unlocksClueId!)) {
      await persistClueUnlock(storyCase.id, node.unlocksClueId!);
    }

    await persistProgress(storyCase.id, node.id, node.endingId);

    if (node.endingId != null || node.choices.isEmpty) {
      emit(DialogueEndingReached(
        activeCase: storyCase,
        terminalNode: node,
        endingId: node.endingId ?? 'default_end',
        unlockedClueIds: updatedClues,
      ));
      return;
    }

    emit(DialogueNodeActive(
      activeCase: storyCase,
      node: node,
      unlockedClueIds: updatedClues,
      evaluatedChoices: node.choices,
    ));
  }
}
