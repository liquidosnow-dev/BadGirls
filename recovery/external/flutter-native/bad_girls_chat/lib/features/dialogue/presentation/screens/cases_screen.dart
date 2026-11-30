import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../bloc/dialogue_cubit.dart';
import 'chat_screen.dart';

/// Dossier selection: the case file list, sorted by story order.
class CasesScreen extends StatelessWidget {
  const CasesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF060A0F),
      appBar: AppBar(
        title: const Text('CASE DOSSIERS'),
        backgroundColor: const Color(0xFF0B1220),
      ),
      body: BlocBuilder<DialogueCubit, DialogueState>(
        builder: (context, state) => switch (state) {
          CasesLoaded() => ListView.builder(
              itemCount: state.cases.length,
              itemBuilder: (_, i) {
                final c = state.cases[i];
                return Card(
                  color: const Color(0xFF0E1626),
                  margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                  child: ListTile(
                    title: Text(c.title,
                        style: const TextStyle(color: Color(0xFFE6F4FF))),
                    subtitle: Text(c.synopsis,
                        style: const TextStyle(color: Color(0xFF5E7396))),
                    trailing: const Icon(Icons.chevron_right,
                        color: Color(0xFF35E0FF)),
                    onTap: () {
                      context.read<DialogueCubit>().openCase(c.id);
                      Navigator.of(context).push(MaterialPageRoute(
                          builder: (_) => const ChatScreen()));
                    },
                  ),
                );
              },
            ),
          DialogueError(:final message) =>
            Center(child: Text('SEALED: $message')),
          _ => const Center(child: CircularProgressIndicator()),
        },
      ),
    );
  }
}
