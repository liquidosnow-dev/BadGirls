import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_bloc/flutter_bloc.dart';
import 'core/security/attestation_logger.dart';
import 'core/security/ed25519_signer.dart';
import 'features/dialogue/application/dialogue_engine.dart';
import 'features/dialogue/data/adapters/memory_storage_adapter.dart';
import 'features/dialogue/presentation/bloc/dialogue_cubit.dart';
import 'features/dialogue/presentation/screens/cases_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Zero-trust bootstrap: identity before anything else speaks.
  final signer = await Ed25519Signer.generate();
  final attestation = AttestationLogger(signer);

  try {
    attestation.transitionTo(LiquidStage.L1_identity);
    await attestation.append({'type': 'identity.provisioned'});

    // Sovereign content: story bundles ship inside the app bundle.
    final bundles = <Map<String, dynamic>>[];
    for (final name in ['case_001', 'case_002']) {
      final raw = await rootBundle.loadString('assets/story/$name.json');
      bundles.add(json.decode(raw) as Map<String, dynamic>);
    }
    final graph = MemoryStoryGraphRepository.fromJsonBundles(bundles);

    // Fail-closed: a graph that cannot prove reachability halts the boot.
    for (final b in bundles) {
      final report = await graph.validateGraph(b['case']['id'] as String);
      if (!report.isSound) {
        await attestation.append({
          'type': 'graph.rejected',
          'caseId': b['case']['id'],
          'diagnostics': report.diagnostics,
        });
        attestation.transitionTo(LiquidStage.L5_sealed);
        throw StateError(
            'BLOCKED: story graph ${b['case']['id']} failed validation: '
            '${report.diagnostics}');
      }
    }

    attestation.transitionTo(LiquidStage.L2_graphLoaded);
    await attestation.append({
      'type': 'graph.loaded',
      'cases': bundles.map((b) => b['case']['id']).toList(),
    });

    final engine = DialogueEngine(
      graph: graph,
      progress: MemoryProgressRepository(),
    );

    attestation.transitionTo(LiquidStage.L3_sessionActive);
    await attestation.append({'type': 'session.ready'});

    runApp(BadGirlsApp(engine: engine));
  } on StateError catch (e) {
    // Fail-closed: no runApp, no half-alive UI. The app seals.
    runApp(MaterialApp(
      home: Scaffold(
        body: Center(
          child: Text('SOVEREIGN BOOT HALTED\n${e.message}',
              textAlign: TextAlign.center),
        ),
      ),
    ));
  }
}

class BadGirlsApp extends StatelessWidget {
  final DialogueEngine engine;
  const BadGirlsApp({super.key, required this.engine});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'bad_girls_chat',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark(useMaterial3: true),
      home: BlocProvider(
        create: (_) => DialogueCubit(engine)..loadCases(),
        child: const CasesScreen(),
      ),
    );
  }
}
