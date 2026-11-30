# bad_girls_chat

Sovereign, offline-first mobile narrative engine. Branching interactive story
graphs, on-device local AI inference, and zero-trust cryptographic security.
No cloud. No telemetry. No stubs.

## Architecture (Feature-First Clean Architecture)

```
lib/
├── core/
│   ├── security/            # JCS (RFC 8785) · Ed25519 · Merkle · L0→L5 lifecycle
│   └── storage/             # swappable storage adapter contract + zero-disk driver
└── features/
    ├── dialogue/
    │   ├── domain/          # immutable entities + repository contracts
    │   ├── application/     # DialogueEngine: traversal, gating, DFS validation
    │   ├── data/            # Drift SQLite schema · in-memory drivers
    │   └── presentation/    # DialogueCubit FSM · chat / choice bar / dossiers
    └── narrative/
        └── services/        # LocalLlmService: isolate worker, GBNF, ChatML
```

Rules enforced by the verifier:
- Presentation never imports Drift or generated code (FFCA isolation).
- Every story graph proves full reachability + ≥1 terminal via recursive DFS.
- Every engine/attestation failure path throws `StateError('BLOCKED: …')`.
- Zero `UnimplementedError` / TODO / placeholder markers anywhere.

## Run

```sh
flutter pub get
flutter pub run build_runner build   # generates drift_offline_storage.g.dart
flutter run
```

## Verify (no toolchain required — pure physical disk audit)

```sh
sh scripts/verify-v2.sh     # manifest · zero-stub · graph DFS · structure · Merkle root
```

## Turn gate

```sh
sh scripts/step-gate.sh begin && sh scripts/step-gate.sh step   # 3-step mechanical limit
```

## Content

Story bundles live in `assets/story/*.json`: cases, nodes, evidence-gated
choices, and terminal endings. Case 002 cross-references Case 001 (Halloway
Pier) — the threads converge.
