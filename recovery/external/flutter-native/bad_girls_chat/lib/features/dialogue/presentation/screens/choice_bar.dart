import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../domain/entities/dialogue_node_entity.dart';
import '../bloc/dialogue_cubit.dart';

/// Branching decision bar. Locked choices (missing evidence) render dimmed
/// and are not tappable — fail-closed at the UI edge as in the engine.
class ChoiceBar extends StatelessWidget {
  final DialogueNodeEntity node;
  final Set<String> heldClueIds;
  const ChoiceBar({super.key, required this.node, required this.heldClueIds});

  @override
  Widget build(BuildContext context) {
    final available = node.availableChoices(heldClueIds);
    final locked = node.choices.where((c) => !available.contains(c)).toList();
    return SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final c in available)
            SizedBox(
              width: double.infinity,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
                child: FilledButton(
                  style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF123B4A)),
                  onPressed: () =>
                      context.read<DialogueCubit>().choose(c.id),
                  child: Text(c.text),
                ),
              ),
            ),
          for (final c in locked)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Text('LOCKED — ${c.text}',
                  style: const TextStyle(color: Color(0xFF44506A))),
            ),
          const SizedBox(height: 8),
        ],
      ),
    );
  }
}
