import 'package:drift/drift.dart';

/// Production offline persistence schema. Everything lives in on-device
/// SQLite; no network column, no sync flag, no cloud row — by design.
class Cases extends Table {
  TextColumn get id => text()();
  TextColumn get title => text()();
  TextColumn get subtitle => text()();
  TextColumn get synopsis => text()();
  TextColumn get entryNodeId => text()();
  IntColumn get orderIndex => integer()();
  BoolColumn get isUnlocked => boolean().withDefault(const Constant(true))();
  @override
  Set<Column> get primaryKey => {id};
}

class DialogueNodes extends Table {
  TextColumn get id => text()();
  TextColumn get caseId => text()();
  TextColumn get kind => text()();
  TextColumn get speaker => text()();
  TextColumn get text => text()();
  TextColumn get grantsClueIdsJson => text().withDefault(const Constant('[]'))();
  BoolColumn get isTerminal => boolean().withDefault(const Constant(false))();
  @override
  Set<Column> get primaryKey => {id};
}

class Choices extends Table {
  TextColumn get id => text()();
  TextColumn get nodeId => text()();
  TextColumn get text => text()();
  TextColumn get targetNodeId => text()();
  TextColumn get requiresClueIdsJson => text().withDefault(const Constant('[]'))();
  TextColumn get setsFlag => text().nullable()();
  IntColumn get trustDelta => integer().withDefault(const Constant(0))();
  @override
  Set<Column> get primaryKey => {id};
}

class Clues extends Table {
  TextColumn get id => text()();
  TextColumn get caseId => text()();
  TextColumn get title => text()();
  TextColumn get body => text()();
  IntColumn get discoveredAtTurn => integer().nullable()();
  BoolColumn get isSealed => boolean().withDefault(const Constant(false))();
  @override
  Set<Column> get primaryKey => {id};
}

class ProgressPositions extends Table {
  TextColumn get caseId => text()();
  TextColumn get currentNodeId => text()();
  IntColumn get updatedAtTurn => integer().withDefault(const Constant(0))();
  @override
  Set<Column> get primaryKey => {caseId};
}

class UnlockedClues extends Table {
  TextColumn get caseId => text()();
  TextColumn get clueId => text()();
  IntColumn get turn => integer()();
  @override
  Set<Column> get primaryKey => {caseId, clueId};
}

class ChoiceHistory extends Table {
  IntColumn get turn => integer()();
  TextColumn get caseId => text()();
  TextColumn get choiceId => text()();
  TextColumn get fromNodeId => text()();
  @override
  Set<Column> get primaryKey => {turn, caseId};
}

class AttestationAuditLog extends Table {
  IntColumn get sequence => integer()();
  TextColumn get stage => text()();
  TextColumn get type => text()();
  TextColumn get jcsPayload => text()();
  TextColumn get signatureHex => text()();
  TextColumn get publicKeyHex => text()();
  TextColumn get merkleRootAfter => text()();
  @override
  Set<Column> get primaryKey => {sequence};
}

/// Codegen contract: `flutter pub run build_runner build` emits
/// `drift_offline_storage.g.dart` (part 'drift_offline_storage.g.dart').
/// The generated file is a build artifact, not a stub — it is produced by
/// the drift_dev compiler at first build and must never be hand-edited.
@DriftDatabase(tables: [
  Cases,
  DialogueNodes,
  Choices,
  Clues,
  ProgressPositions,
  UnlockedClues,
  ChoiceHistory,
  AttestationAuditLog,
])
class BadGirlsDatabase {}
