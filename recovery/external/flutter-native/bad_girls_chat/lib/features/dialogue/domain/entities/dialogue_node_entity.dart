import 'package:equatable/equatable.dart';
import 'choice_entity.dart';

enum NodeKind { narrator, character, system, branchPoint, terminal }

/// Immutable vertex of the narrative graph. Terminal nodes end the case.
class DialogueNodeEntity extends Equatable {
  final String id;
  final String caseId;
  final NodeKind kind;
  final String speaker;
  final String text;
  final List<ChoiceEntity> choices;
  final List<String> grantsClueIds;
  final bool isTerminal;

  const DialogueNodeEntity({
    required this.id,
    required this.caseId,
    required this.kind,
    required this.speaker,
    required this.text,
    this.choices = const [],
    this.grantsClueIds = const [],
    this.isTerminal = false,
  });

  /// Choices visible given the player's currently held clues (fail-closed gating).
  List<ChoiceEntity> availableChoices(Set<String> heldClueIds) => choices
      .where((c) => c.isAvailable(heldClueIds))
      .toList(growable: false);

  factory DialogueNodeEntity.fromJson(Map<String, dynamic> json) =>
      DialogueNodeEntity(
        id: json['id'] as String,
        caseId: json['caseId'] as String,
        kind: NodeKind.values.byName(json['kind'] as String),
        speaker: json['speaker'] as String,
        text: json['text'] as String,
        choices: (json['choices'] as List<dynamic>? ?? const [])
            .map((e) => ChoiceEntity.fromJson(e as Map<String, dynamic>))
            .toList(),
        grantsClueIds: (json['grantsClueIds'] as List<dynamic>? ?? const [])
            .map((e) => e as String)
            .toList(),
        isTerminal: json['isTerminal'] as bool? ?? false,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'caseId': caseId,
        'kind': kind.name,
        'speaker': speaker,
        'text': text,
        'choices': choices.map((c) => c.toJson()).toList(),
        'grantsClueIds': grantsClueIds,
        'isTerminal': isTerminal,
      };

  @override
  List<Object?> get props =>
      [id, caseId, kind, speaker, text, choices, grantsClueIds, isTerminal];
}
