import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../bloc/dialogue_cubit.dart';
import 'choice_bar.dart';

/// Transcript view: renders the accumulated narrative with a neon-noir
/// terminal aesthetic. Choices render through ChoiceBar below the text.
class ChatScreen extends StatelessWidget {
  const ChatScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<DialogueCubit, DialogueState>(
      builder: (context, state) {
        return switch (state) {
          NodePresented() => _Transcript(
              speaker: state.node.speaker,
              transcript: state.transcript,
              bottom: ChoiceBar(node: state.node, heldClueIds: state.heldClueIds),
            ),
          TerminalReached() => _Transcript(
              speaker: state.ending.speaker,
              transcript: state.transcript,
              bottom: const _CaseClosedBanner(),
            ),
          DialogueError(:final message) =>
            Scaffold(body: Center(child: Text('SEALED: $message'))),
          _ => const Scaffold(body: Center(child: CircularProgressIndicator())),
        };
      },
    );
  }
}

class _Transcript extends StatelessWidget {
  final String speaker;
  final List<String> transcript;
  final Widget bottom;
  const _Transcript(
      {required this.speaker, required this.transcript, required this.bottom});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF060A0F),
      appBar: AppBar(
        title: Text(speaker),
        backgroundColor: const Color(0xFF0B1220),
      ),
      body: Column(
        children: [
          Expanded(
            child: ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: transcript.length,
              itemBuilder: (_, i) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Text(
                  transcript[i],
                  style: const TextStyle(
                      color: Color(0xFF9FE8FF), fontSize: 15, height: 1.5),
                ),
              ),
            ),
          ),
          bottom,
        ],
      ),
    );
  }
}

class _CaseClosedBanner extends StatelessWidget {
  const _CaseClosedBanner();
  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(16),
        color: const Color(0xFF141B2E),
        child: const Text('CASE SEALED — ledger attested, L5.',
            textAlign: TextAlign.center,
            style: TextStyle(color: Color(0xFF7CFFB2))),
      );
}
