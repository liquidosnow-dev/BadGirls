export interface FfcaPackageSpec {
  id: string;
  path: string;
  layer: 'Domain' | 'Data' | 'Presentation' | 'Composition' | 'Shared';
  allowedDependencies: string[];
  responsibility: string;
  keyExports: string[];
}

export interface SqliteTableSpec {
  name: string;
  primaryKey: string;
  columns: { name: string; type: string; description: string }[];
  purpose: string;
}

export interface ReferenceArtifactSpec {
  filename: string;
  layer:
    | 'Tooling'
    | 'Data Asset'
    | 'Domain'
    | 'Data'
    | 'Data Adapter'
    | 'Presentation'
    | 'UI Widget'
    | 'Navigation'
    | 'On-Device AI'
    | 'Security'
    | 'Test Suite'
    | 'Integration';
  primaryFunction: string;
}

export interface ChoiceCondition {
  requiredClueId: string;
  lockReason: string;
}

export interface ChoiceEntity {
  id: string;
  label: string;
  nextNodeId?: string;
  endingId?: string;
  unlockClueId?: string;
  condition?: ChoiceCondition;
}

export interface DialogueNodeEntity {
  id: string;
  speakerName: string;
  speakerRole: string;
  avatarUrl: string;
  timestamp: string;
  text: string;
  autoUnlockClueId?: string;
  choices: ChoiceEntity[];
}

export interface ClueEntity {
  id: string;
  title: string;
  category: 'Physical' | 'Cryptographic' | 'Testimonial';
  summary: string;
  discoveredAtNodeId: string;
}

export interface EndingEntity {
  id: string;
  title: string;
  classification: 'Resolved' | 'Compromised' | 'Open Trail';
  epilogue: string;
}

export interface CaseEntity {
  id: string;
  code: string;
  title: string;
  synopsis: string;
  coverImageUrl: string;
  estimatedMinutes: number;
  startNodeId: string;
  clues: ClueEntity[];
  nodes: DialogueNodeEntity[];
  endings: EndingEntity[];
}

export const FFCA_PACKAGES: FfcaPackageSpec[] = [
  {
    id: 'chat_domain',
    path: 'features/chat/chat_domain',
    layer: 'Domain',
    allowedDependencies: ['Pure Dart (Zero UI / Zero DB / Zero Network)'],
    responsibility:
      'Houses pure immutable business models (CaseEntity, DialogueNodeEntity, ChoiceEntity, ClueEntity, EndingEntity) and abstract repository contracts.',
    keyExports: [
      'CaseEntity',
      'DialogueNodeEntity',
      'ChoiceCondition',
      'CaseRepositoryContract',
      'PlayerStateRepositoryContract',
    ],
  },
  {
    id: 'chat_data',
    path: 'features/chat/chat_data',
    layer: 'Data',
    allowedDependencies: ['chat_domain', 'drift_sqlite', 'dart:ffi'],
    responsibility:
      'Implements repository contracts by coordinating Drift SQLite DAOs, JSON asset loaders, and background FFI LLM isolates.',
    keyExports: [
      'DriftStorageAdapter',
      'InMemoryStorageAdapter',
      'StorageAdapterFactory',
      'LocalLLMServiceImpl',
    ],
  },
  {
    id: 'chat_presentation',
    path: 'features/chat/chat_presentation',
    layer: 'Presentation',
    allowedDependencies: ['chat_domain', 'shared/ui_kit', 'flutter_bloc'],
    responsibility:
      'Implements DialogueCubit finite state machine and compiled Flutter views (ChatScreen, CasesScreen, MessageBubble, ChoiceBar, ClueSheet).',
    keyExports: [
      'DialogueCubit',
      'DialogueNodeActive',
      'DialogueEndingReached',
      'ChatScreen',
      'ClueSheet',
    ],
  },
  {
    id: 'mobile_app',
    path: 'apps/mobile_app',
    layer: 'Composition',
    allowedDependencies: ['chat_domain', 'chat_data', 'chat_presentation', 'shared/ui_kit'],
    responsibility:
      'Composition root wiring storage adapter selection, GoRouter callbacks (onSelectCase, onExitCase), and attestation hooks.',
    keyExports: ['AppRouter', 'StorageConfig', 'main()'],
  },
  {
    id: 'ui_kit',
    path: 'shared/ui_kit',
    layer: 'Shared',
    allowedDependencies: ['flutter/material'],
    responsibility:
      'Shared design tokens, typography scales, trusted GenUI widget catalog, and zero-dependency base surfaces.',
    keyExports: ['TrustedGenUICatalog', 'AppThemeTokens', 'EvidenceBadge'],
  },
];

export const SQLITE_TABLES: SqliteTableSpec[] = [
  {
    name: 'PlayerProgressTable',
    primaryKey: 'caseId',
    purpose: 'Maps each case to its active dialogue node with atomic upsert timestamps.',
    columns: [
      { name: 'caseId', type: 'TEXT PK', description: 'Stable case identifier (e.g., case_001)' },
      { name: 'currentNodeId', type: 'TEXT NOT NULL', description: 'Active node ID in story graph' },
      { name: 'updatedAt', type: 'INTEGER NOT NULL', description: 'Epoch milliseconds of last transition' },
    ],
  },
  {
    name: 'UnlockedCluesTable',
    primaryKey: '(caseId, clueId)',
    purpose: 'Tracks discovered evidence clues per case to evaluate choice prerequisites.',
    columns: [
      { name: 'caseId', type: 'TEXT NOT NULL', description: 'Case scope identifier' },
      { name: 'clueId', type: 'TEXT NOT NULL', description: 'Unlocked clue ID' },
      { name: 'unlockedAt', type: 'INTEGER NOT NULL', description: 'Discovery timestamp' },
    ],
  },
  {
    name: 'ChoiceHistoryTable',
    primaryKey: 'id (AUTO INCREMENT)',
    purpose: 'Chronological append-only log of player decisions for replay and audit hashing.',
    columns: [
      { name: 'id', type: 'INTEGER PK', description: 'Auto-incrementing sequence number' },
      { name: 'caseId', type: 'TEXT NOT NULL', description: 'Case identifier' },
      { name: 'nodeId', type: 'TEXT NOT NULL', description: 'Origin dialogue node' },
      { name: 'choiceId', type: 'TEXT NOT NULL', description: 'Selected choice ID' },
      { name: 'chosenAt', type: 'INTEGER NOT NULL', description: 'Decision timestamp' },
    ],
  },
  {
    name: 'CaseCacheTable',
    primaryKey: 'caseId',
    purpose: 'Caches validated JSON case definitions locally for instant offline indexing.',
    columns: [
      { name: 'caseId', type: 'TEXT PK', description: 'Case identifier' },
      { name: 'schemaVersion', type: 'INTEGER NOT NULL', description: 'Story asset format version' },
      { name: 'rawJson', type: 'TEXT NOT NULL', description: 'Validated JSON payload' },
    ],
  },
];

export const REFERENCE_ARTIFACTS: ReferenceArtifactSpec[] = [
  {
    filename: 'validate_story_data.dart',
    layer: 'Tooling',
    primaryFunction: 'Pre-build validator checking story graph reachability and asset references.',
  },
  {
    filename: 'case_001.json',
    layer: 'Data Asset',
    primaryFunction: 'Validated narrative vertical slice containing branching paths and clue prerequisites.',
  },
  {
    filename: 'dialogue_domain_contracts_v2.dart',
    layer: 'Domain',
    primaryFunction: 'Pure Dart business entities and abstract repository contracts.',
  },
  {
    filename: 'drift_offline_storage.dart',
    layer: 'Data',
    primaryFunction: 'SQLite table definitions (PlayerProgressTable, UnlockedCluesTable) and DAOs.',
  },
  {
    filename: 'storage_adapter_interface.dart',
    layer: 'Data Adapter',
    primaryFunction: 'Swappable storage factory supporting Drift SQLite and in-memory test drivers.',
  },
  {
    filename: 'dialogue_cubit.dart',
    layer: 'Presentation',
    primaryFunction: 'BLoC/Cubit finite state machine governing dialogue flow and clue unlocks.',
  },
  {
    filename: 'message_bubble.dart',
    layer: 'UI Widget',
    primaryFunction: 'Formats narrative beats, speaker headers, avatar portraits, and clue badges.',
  },
  {
    filename: 'choice_bar.dart',
    layer: 'UI Widget',
    primaryFunction: 'Renders active dialogue choices, displaying lock reasons for unmet prerequisites.',
  },
  {
    filename: 'chat_screen.dart',
    layer: 'UI Widget',
    primaryFunction: 'Auto-scrolling transcript UI connecting DialogueCubit state streams to Flutter.',
  },
  {
    filename: 'cases_screen.dart',
    layer: 'UI Widget',
    primaryFunction: 'Dossier selection screen rendering case titles, synopses, and progress chips.',
  },
  {
    filename: 'clue_sheet.dart',
    layer: 'UI Widget',
    primaryFunction: 'Modal bottom sheet displaying unlocked evidence items and discovery descriptions.',
  },
  {
    filename: 'app_router.dart',
    layer: 'Navigation',
    primaryFunction: 'Decoupled route generator using callback injection (onSelectCase, onExitCase).',
  },
  {
    filename: 'local_llm_service.dart',
    layer: 'On-Device AI',
    primaryFunction: 'Non-blocking FFI isolate service for streaming local GGUF models.',
  },
  {
    filename: 'attestation_logger.dart',
    layer: 'Security',
    primaryFunction: 'Ed25519-signed JCS audit log and domain-separated Merkle rollup engine.',
  },
  {
    filename: 'persistence_unit_tests.dart',
    layer: 'Test Suite',
    primaryFunction: 'Unit tests verifying node progress, clue isolation, and cache resolution.',
  },
  {
    filename: 'dialogue_cubit_test.dart',
    layer: 'Test Suite',
    primaryFunction: 'Unit tests verifying state emissions, choice navigation, and clue side-effects.',
  },
  {
    filename: 'chat_screen_test.dart',
    layer: 'Test Suite',
    primaryFunction: 'Widget tests verifying transcript rendering and ending card transitions.',
  },
  {
    filename: 'offline_launch_test.dart',
    layer: 'Integration',
    primaryFunction: 'End-to-end integration test simulating airplane mode boot, clue unlocks, and state restore.',
  },
  {
    filename: 'dialogue_domain_contracts.dart',
    layer: 'Domain',
    primaryFunction: 'Baseline domain interface contract definition for character interactions and branching logic.',
  },
];

export const STORY_CASES: CaseEntity[] = [
  {
    id: 'case_001',
    code: 'CASE 001',
    title: 'The Midnight Ledger',
    synopsis:
      'An unauthorized Merkle checkpoint surfaces inside the offline archive vault. Interrogate Elena Rostova and Soren Kael to uncover who altered the root signature.',
    coverImageUrl: '/src/assets/images/case_midnight_ledger_1795942489660.jpg',
    estimatedMinutes: 6,
    startNodeId: 'node_01_briefing',
    clues: [
      {
        id: 'clue_brass_cipher',
        title: 'Brass Desk Cipher Key',
        category: 'Physical',
        summary: 'Engraved index key stamped 0x01 found beneath the archive blotter, matching the vault locker sequence.',
        discoveredAtNodeId: 'node_02_archive_desk',
      },
      {
        id: 'clue_ledger_checksum',
        title: 'Tampered JCS Checksum',
        category: 'Cryptographic',
        summary: 'Canonical JSON serialization log proving Soren re-signed leaf #14 three minutes after lockdown.',
        discoveredAtNodeId: 'node_04_elena_terminal',
      },
      {
        id: 'clue_vault_manifest',
        title: 'Air-Gapped Export Manifest',
        category: 'Testimonial',
        summary: 'Signed transfer receipt showing an external GGUF weight shard left the vault before midnight.',
        discoveredAtNodeId: 'node_05_soren_confrontation',
      },
    ],
    nodes: [
      {
        id: 'node_01_briefing',
        speakerName: 'Mara Vance',
        speakerRole: 'Lead Investigator',
        avatarUrl: '/src/assets/images/avatar_mara_vance_1795942489199.jpg',
        timestamp: '23:42',
        text: 'The offline verification daemon halted at stage L4. Someone appended an unscheduled leaf to the midnight ledger while the building was air-gapped. Where do we begin?',
        choices: [
          {
            id: 'ch_inspect_desk',
            label: 'Examine the physical archive desk and blotter logs',
            nextNodeId: 'node_02_archive_desk',
            unlockClueId: 'clue_brass_cipher',
          },
          {
            id: 'ch_question_elena',
            label: 'Question Elena Rostova at the cryptographic terminal',
            nextNodeId: 'node_04_elena_terminal',
            unlockClueId: 'clue_ledger_checksum',
          },
          {
            id: 'ch_confront_soren_direct',
            label: 'Confront Soren Kael in the cold-storage annex',
            nextNodeId: 'node_03_soren_annex',
          },
        ],
      },
      {
        id: 'node_02_archive_desk',
        speakerName: 'Mara Vance',
        speakerRole: 'Lead Investigator',
        avatarUrl: '/src/assets/images/avatar_mara_vance_1795942489199.jpg',
        timestamp: '23:47',
        text: 'Beneath the 1928 ledger sleeve sits a heavy brass cipher key stamped 0x01, still warm from a vault lamp. Elena watches from the corridor with a printed stack of JCS hashes.',
        choices: [
          {
            id: 'ch_elena_with_key',
            label: 'Cross-reference the brass key against Elena’s JCS terminal',
            nextNodeId: 'node_04_elena_terminal',
            unlockClueId: 'clue_ledger_checksum',
          },
          {
            id: 'ch_annex_with_key',
            label: 'Use the brass cipher key to unlock Soren’s annex locker',
            nextNodeId: 'node_05_soren_confrontation',
            unlockClueId: 'clue_vault_manifest',
            condition: {
              requiredClueId: 'clue_brass_cipher',
              lockReason: 'Requires Brass Desk Cipher Key',
            },
          },
        ],
      },
      {
        id: 'node_03_soren_annex',
        speakerName: 'Soren Kael',
        speakerRole: 'Systems Custodian',
        avatarUrl: '/src/assets/images/avatar_soren_kael_1795942491449.jpg',
        timestamp: '23:51',
        text: 'You are chasing clock drift, Mara. The SQLite cache rolled over cleanly and my Ed25519 key never left my lanyard. Unless you have hard cryptographic proof, step out of the annex.',
        choices: [
          {
            id: 'ch_back_to_elena',
            label: 'Pull back and verify the raw JCS hashes with Elena',
            nextNodeId: 'node_04_elena_terminal',
            unlockClueId: 'clue_ledger_checksum',
          },
          {
            id: 'ch_present_checksum_early',
            label: 'Present the tampered JCS checksum and demand the vault manifest',
            nextNodeId: 'node_05_soren_confrontation',
            unlockClueId: 'clue_vault_manifest',
            condition: {
              requiredClueId: 'clue_ledger_checksum',
              lockReason: 'Requires Tampered JCS Checksum from Elena',
            },
          },
        ],
      },
      {
        id: 'node_04_elena_terminal',
        speakerName: 'Elena Rostova',
        speakerRole: 'Chief Cryptographer',
        avatarUrl: '/src/assets/images/avatar_elena_rostova_1795942490112.jpg',
        timestamp: '23:55',
        text: 'Look at leaf #14 in the domain-separated Merkle tree. Someone hashed an internal 0x01 node payload using Soren’s secondary custodian key three minutes after doors locked.',
        choices: [
          {
            id: 'ch_press_soren_checksum',
            label: 'Take the tampered JCS checksum straight to Soren Kael',
            nextNodeId: 'node_05_soren_confrontation',
            unlockClueId: 'clue_vault_manifest',
          },
          {
            id: 'ch_inspect_desk_late',
            label: 'Check the archive desk first for physical transfer hardware',
            nextNodeId: 'node_02_archive_desk',
            unlockClueId: 'clue_brass_cipher',
          },
        ],
      },
      {
        id: 'node_05_soren_confrontation',
        speakerName: 'Soren Kael',
        speakerRole: 'Systems Custodian',
        avatarUrl: '/src/assets/images/avatar_soren_kael_1795942491449.jpg',
        timestamp: '00:03',
        text: 'Fine. The manifest shows an emergency offline export of the quantized model weights before the audit freeze. I re-signed the root so the local runtime wouldn’t halt.',
        choices: [
          {
            id: 'ch_seal_l5_audit',
            label: 'Append Soren’s confession to the JCS log and seal at L5 Verified',
            endingId: 'ending_audit_exposed',
          },
          {
            id: 'ch_accept_quiet_patch',
            label: 'Authorize an emergency key rotation without alerting the board',
            endingId: 'ending_sealed_pact',
            condition: {
              requiredClueId: 'clue_brass_cipher',
              lockReason: 'Requires Brass Desk Cipher Key to rotate annex keys',
            },
          },
        ],
      },
    ],
    endings: [
      {
        id: 'ending_audit_exposed',
        title: 'L5 Attestation Sealed — Chain Preserved',
        classification: 'Resolved',
        epilogue:
          'You anchor the tampered checksum, brass key serial, and Soren’s signed confession into a fresh domain-separated Merkle root. The offline story ledger resumes with zero silent mutations.',
      },
      {
        id: 'ending_sealed_pact',
        title: 'Quiet Key Rotation — Shadow Branch',
        classification: 'Compromised',
        epilogue:
          'Using the brass cipher key, you rotate the custodian credentials before dawn. The model weights remain protected, though an unanchored gap lingers in the historical audit log.',
      },
    ],
  },
  {
    id: 'case_002',
    code: 'CASE 002',
    title: 'The Harbor Vault',
    synopsis:
      'A maritime cold-storage node reports ring-buffer overrun during an offline acoustic sweep. Trace the missing shard across dockside terminals.',
    coverImageUrl: '/src/assets/images/case_harbor_vault_1795942489749.jpg',
    estimatedMinutes: 4,
    startNodeId: 'hv_01_dock',
    clues: [
      {
        id: 'clue_dock_manifest',
        title: 'Pier 4 Ring-Buffer Dump',
        category: 'Cryptographic',
        summary: 'Raw SPSC ring buffer snapshot capturing 16kHz acoustic telemetry before the isolate OOM reboot.',
        discoveredAtNodeId: 'hv_02_terminal',
      },
      {
        id: 'clue_acoustic_seal',
        title: 'Acoustic Seal Signature',
        category: 'Physical',
        summary: 'Resonance stamp matching Locker 117 inside the concrete maritime vault.',
        discoveredAtNodeId: 'hv_03_lockers',
      },
    ],
    nodes: [
      {
        id: 'hv_01_dock',
        speakerName: 'Mara Vance',
        speakerRole: 'Lead Investigator',
        avatarUrl: '/src/assets/images/avatar_mara_vance_1795942489199.jpg',
        timestamp: '19:14',
        text: 'The harbor vault isolate pool recovered from a heap fault 40 seconds ago. The SPSC buffer still holds residual telemetry if we read it before compaction.',
        choices: [
          {
            id: 'hv_ch_terminal',
            label: 'Read the SPSC buffer pointer at the aluminum terminal desk',
            nextNodeId: 'hv_02_terminal',
            unlockClueId: 'clue_dock_manifest',
          },
          {
            id: 'hv_ch_lockers',
            label: 'Inspect steel lockers 101–118 along the west concrete wall',
            nextNodeId: 'hv_03_lockers',
            unlockClueId: 'clue_acoustic_seal',
          },
        ],
      },
      {
        id: 'hv_02_terminal',
        speakerName: 'Elena Rostova',
        speakerRole: 'Chief Cryptographer',
        avatarUrl: '/src/assets/images/avatar_elena_rostova_1795942490112.jpg',
        timestamp: '19:21',
        text: 'Zero-copy pointer read succeeded. The acoustic stream points directly toward Locker 117, and someone left an unverified manifest entry waiting for signature.',
        choices: [
          {
            id: 'hv_ch_open_117',
            label: 'Cross-check Locker 117 with the acoustic seal',
            nextNodeId: 'hv_03_lockers',
            unlockClueId: 'clue_acoustic_seal',
          },
          {
            id: 'hv_ch_finalize_vault',
            label: 'Seal the recovered vault telemetry and close the sweep',
            endingId: 'ending_vault_recovered',
            condition: {
              requiredClueId: 'clue_acoustic_seal',
              lockReason: 'Requires Acoustic Seal Signature from Lockers',
            },
          },
        ],
      },
      {
        id: 'hv_03_lockers',
        speakerName: 'Mara Vance',
        speakerRole: 'Lead Investigator',
        avatarUrl: '/src/assets/images/avatar_mara_vance_1795942489199.jpg',
        timestamp: '19:28',
        text: 'Locker 117 holds a cold-stored hardware token engraved with the vault acoustic seal. Only one step remains.',
        choices: [
          {
            id: 'hv_ch_return_terminal',
            label: 'Return to the terminal to dump the SPSC ring buffer first',
            nextNodeId: 'hv_02_terminal',
            unlockClueId: 'clue_dock_manifest',
          },
          {
            id: 'hv_ch_commit_recovery',
            label: 'Commit the hardware seal and finalize vault recovery',
            endingId: 'ending_vault_recovered',
            condition: {
              requiredClueId: 'clue_dock_manifest',
              lockReason: 'Requires Pier 4 Ring-Buffer Dump from Terminal',
            },
          },
          {
            id: 'hv_ch_leave_open',
            label: 'Archive the seal locally and depart before tide lock',
            endingId: 'ending_silent_departure',
          },
        ],
      },
    ],
    endings: [
      {
        id: 'ending_vault_recovered',
        title: 'Vault Telemetry Recovered & Anchored',
        classification: 'Resolved',
        epilogue:
          'Both the SPSC buffer dump and Locker 117 acoustic seal are anchored into the local SQLite ledger with full Ed25519 attestation.',
      },
      {
        id: 'ending_silent_departure',
        title: 'Partial Archive — Unverified Buffer',
        classification: 'Open Trail',
        epilogue:
          'You secure the physical hardware seal before tide lock, leaving the terminal ring-buffer telemetry flagged for follow-up inspection.',
      },
    ],
  },
];
