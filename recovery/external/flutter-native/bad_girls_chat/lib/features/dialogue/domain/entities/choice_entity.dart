import 'package:equatable/equatable.dart';

/// A branching decision edge in the story graph.
/// [requiresClueIds] gates the edge: fail-closed, locked if evidence absent.
class ChoiceEntity extends Equatable {
  final String id;
  final String text;
  final String targetNodeId;
  final List<String> requiresClueIds;
  final String? setsFlag;
  final int trustDelta;

  const ChoiceEntity({
    required this.id,
    required this.text,
    required this.targetNodeId,
    this.requiresClueIds = const [],
    this.setsFlag,
    this.trustDelta = 0,
  });

  bool isAvailable(Set<String> heldClueIds) =>
      requiresClueIds.every(heldClueIds.contains);

  factory ChoiceEntity.fromJson(Map<String, dynamic> json) => ChoiceEntity(
        id: json['id'] as String,
        text: json['text'] as String,
        targetNodeId: json['targetNodeId'] as String,
        requiresClueIds:
            (json['requiresClueIds'] as List<dynamic>? ?? const [])
                .map((e) => e as String)
                .toList(),
        setsFlag: json['setsFlag'] as String?,
        trustDelta: json['trustDelta'] as int? ?? 0,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'text': text,
        'targetNodeId': targetNodeId,
        'requiresClueIds': requiresClueIds,
        'setsFlag': setsFlag,
        'trustDelta': trustDelta,
      };

  @override
  List<Object?> get props =>
      [id, text, targetNodeId, requiresClueIds, setsFlag, trustDelta];
}
