import 'package:equatable/equatable.dart';

/// Immutable dossier evidence granted by story nodes.
/// Sealed clues are immutable once discovered (zero-trust audit invariant).
class ClueEntity extends Equatable {
  final String id;
  final String caseId;
  final String title;
  final String body;
  final int? discoveredAtTurn;
  final bool isSealed;

  const ClueEntity({
    required this.id,
    required this.caseId,
    required this.title,
    required this.body,
    this.discoveredAtTurn,
    this.isSealed = false,
  });

  ClueEntity seal({required int turn}) => ClueEntity(
        id: id,
        caseId: caseId,
        title: title,
        body: body,
        discoveredAtTurn: turn,
        isSealed: true,
      );

  factory ClueEntity.fromJson(Map<String, dynamic> json) => ClueEntity(
        id: json['id'] as String,
        caseId: json['caseId'] as String,
        title: json['title'] as String,
        body: json['body'] as String,
        discoveredAtTurn: json['discoveredAtTurn'] as int?,
        isSealed: json['isSealed'] as bool? ?? false,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'caseId': caseId,
        'title': title,
        'body': body,
        'discoveredAtTurn': discoveredAtTurn,
        'isSealed': isSealed,
      };

  @override
  List<Object?> get props =>
      [id, caseId, title, body, discoveredAtTurn, isSealed];
}
