import 'package:equatable/equatable.dart';

/// Top-level dossier: a playable case with an entry node into its graph.
class CaseEntity extends Equatable {
  final String id;
  final String title;
  final String subtitle;
  final String synopsis;
  final String entryNodeId;
  final int orderIndex;
  final bool isUnlocked;

  const CaseEntity({
    required this.id,
    required this.title,
    required this.subtitle,
    required this.synopsis,
    required this.entryNodeId,
    required this.orderIndex,
    this.isUnlocked = true,
  });

  factory CaseEntity.fromJson(Map<String, dynamic> json) => CaseEntity(
        id: json['id'] as String,
        title: json['title'] as String,
        subtitle: json['subtitle'] as String,
        synopsis: json['synopsis'] as String,
        entryNodeId: json['entryNodeId'] as String,
        orderIndex: json['orderIndex'] as int,
        isUnlocked: json['isUnlocked'] as bool? ?? true,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'title': title,
        'subtitle': subtitle,
        'synopsis': synopsis,
        'entryNodeId': entryNodeId,
        'orderIndex': orderIndex,
        'isUnlocked': isUnlocked,
      };

  @override
  List<Object?> get props =>
      [id, title, subtitle, synopsis, entryNodeId, orderIndex, isUnlocked];
}
