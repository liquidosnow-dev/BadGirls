import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:equatable/equatable.dart';
import '../../../application/dialogue_engine.dart';
import '../../../domain/entities/case_entity.dart';
import '../../../domain/entities/dialogue_node_entity.dart';

sealed class DialogueState extends Equatable {
  const DialogueState();
  @override
  List<Object?> get props => const [];
}

class DialogueInitial extends DialogueState {}

class CasesLoaded extends DialogueState {
  final List<CaseEntity> cases;
  const CasesLoaded(this.cases);
  @override
  List<Object?> get props => [cases];
}

class NodePresented extends DialogueState {
  final String caseId;
  final DialogueNodeEntity node;
  final List<String> transcript;
  final Set<String> heldClueIds;
  final int turn;
  const NodePresented({
    required this.caseId,
    required this.node,
    required this.transcript,
    required this.heldClueIds,
    required this.turn,
  });
  @override
  List<Object?> get props => [caseId, node, transcript, heldClueIds, turn];
}

class TerminalReached extends DialogueState {
  final String caseId;
  final DialogueNodeEntity ending;
  final List<String> transcript;
  final Set<String> heldClueIds;
  const TerminalReached({
    required this.caseId,
    required this.ending,
    required this.transcript,
    required this.heldClueIds,
  });
  @override
  List<Object?> get props => [caseId, ending, transcript, heldClueIds];
}

class DialogueError extends DialogueState {
  final String message;
  const DialogueError(this.message);
  @override
  List<Object?> get props => [message];
}

/// Finite-state machine driving the transcript view, choice bar, and dossier
/// list. Never imports persistence or security internals — engine calls only.
class DialogueCubit extends Cubit<DialogueState> {
  final DialogueEngine _engine;
  DialogueSession? _session;
  List<String> _transcript = const [];

  DialogueCubit(this._engine) : super(DialogueInitial());

  Future<void> loadCases() async {
    final cases = await _engine.listCases();
    emit(CasesLoaded(cases));
  }

  Future<void> openCase(String caseId) async {
    try {
      _session = await _engine.openSession(caseId);
      _transcript = [_session!.currentNode.text];
      _present();
    } on StateError catch (e) {
      emit(DialogueError(e.message));
    }
  }

  Future<void> choose(String choiceId) async {
    final s = _session;
    if (s == null) {
      emit(const DialogueError('BLOCKED: no active session'));
      return;
    }
    try {
      _session = await _engine.applyChoice(s, choiceId);
      _transcript = [..._transcript, _session!.currentNode.text];
      _present();
    } on StateError catch (e) {
      emit(DialogueError(e.message));
    }
  }

  void _present() {
    final s = _session!;
    final node = s.currentNode;
    if (node.isTerminal) {
      emit(TerminalReached(
        caseId: s.caseId,
        ending: node,
        transcript: List.unmodifiable(_transcript),
        heldClueIds: s.heldClueIds,
      ));
    } else {
      emit(NodePresented(
        caseId: s.caseId,
        node: node,
        transcript: List.unmodifiable(_transcript),
        heldClueIds: s.heldClueIds,
        turn: s.turn,
      ));
    }
  }
}
