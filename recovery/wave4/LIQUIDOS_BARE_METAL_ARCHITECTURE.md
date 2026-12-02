# LiquidOS Bare-Metal Architecture

## Design thesis

Mercury S.I.’s “no frameworks, no excuses” ethos should mean that the system’s authority does not depend on React, Flutter, Electron, Tauri, a hosted agent platform, or a model vendor. Those technologies may be used as adapters while recovering or shipping a compatible surface, but they cannot own execution, permissions, telemetry truth, cryptographic evidence, or lifecycle decisions.

The core should be a small, inspectable runtime with explicit memory, threading, capability, serialization, and failure contracts. It should compile from a pinned toolchain, run without a browser or managed UI framework, and expose enough evidence to prove what it did. “Bare metal” here means **direct control of the critical path**, not pretending that a desktop product can safely bypass the operating system kernel, drivers, device permissions, or hardware abstraction layers.

## Authority hierarchy

```text
User
  │ explicit intent and approval
  ▼
Serenity Policy Plane ──────── Mercury Execution Plane
  │ governs risk                  │ plans and performs work
  └──────────────┬───────────────┘
                 ▼
LiquidOS Capability Kernel
  ├── typed IPC and capability tokens
  ├── telemetry adapters
  ├── action adapters
  ├── verifier
  ├── evidence ledger
  └── scheduler / cancellation / recovery
                 │
                 ▼
Operating-system and device boundaries
  ├── POSIX / Windows / macOS APIs
  ├── GPU and display APIs
  ├── audio / input / network
  └── optional Flutter, WebGL, or mobile shells
```

Serenity and Mercury are distinct control roles over one capability kernel. Mercury proposes and sequences. Serenity evaluates policy, freshness, permissions, privacy, and risk. Neither persona gets a hidden bypass around the kernel.

## Layered system

### 1. Boot and supervisor layer

A minimal supervisor owns process startup, configuration, logging, shutdown, crash recovery, and health reporting. It should be a small native executable rather than a framework runtime.

Responsibilities include:

- parse a versioned configuration file;
- verify executable, plugin, model, and policy hashes where required;
- establish the IPC endpoint with restrictive permissions;
- start capability workers with explicit resource limits;
- expose readiness, degraded, and blocked states;
- flush evidence before shutdown;
- restart only declared idempotent workers;
- refuse to report healthy when required dependencies are absent.

The supervisor must distinguish `started`, `ready`, `degraded`, `blocked`, and `crashed`. A process existing is not proof that a capability is operational.

### 2. Capability kernel

The kernel is the only component allowed to invoke privileged adapters. It owns a registry of capabilities such as `telemetry.cpu.read`, `window.open`, `file.read`, `network.query`, `audio.speak`, and `device.pair`.

Every capability has a descriptor:

```text
CapabilityDescriptor {
  id: CapabilityId
  version: SemVer
  platform: PlatformMask
  risk: ReadOnly | Reversible | Sensitive | Destructive | External
  permission: PermissionState
  availability: Available | Unavailable | Blocked | Unknown
  evidence: EvidenceRef?
  limits: ResourceLimits
}
```

A capability request must contain an identity, scope, nonce, expiry, requested input, and policy context. The kernel checks the descriptor and approval receipt before dispatching to an adapter.

### 3. Mercury execution plane

Mercury converts user intent into a deterministic action graph. It may use a local model, parser, or hand-written command grammar, but the resulting plan must be typed and inspectable.

```text
CommandIntent
  → PlanDraft
  → CapabilityResolution
  → RiskClassification
  → ApprovalRequest
  → ActionPlan
  → Execution
  → Verification
  → EvidenceRecord
```

Each step includes an expected effect, timeout, cancellation method, idempotency key, rollback or compensating action, and verifier. Mercury cannot emit `success` directly; it can emit `completed-awaiting-verification`.

### 4. Serenity policy plane

Serenity is not a decorative second chatbot. It is the policy and assurance plane.

It evaluates:

- whether the requested capability exists;
- whether the data is fresh enough for the decision;
- whether the action is within scope;
- whether approval is required;
- whether the action is reversible;
- whether privacy or external-network boundaries are crossed;
- whether the evidence required for verification is available;
- whether the action should be denied, narrowed, delayed, or escalated.

Serenity returns a signed or hash-linked decision object:

```text
PolicyDecision {
  decision: Allow | AllowWithApproval | Deny | Unknown | Degrade
  capability: CapabilityId
  scope: Scope
  reasons: ReasonCode[]
  requiredEvidence: EvidenceType[]
  expiresAt: Timestamp
  policyVersion: Version
}
```

### 5. Adapter layer

Adapters translate the kernel’s stable contracts into operating-system and hardware operations. They must be replaceable and independently testable.

Initial adapters:

- Windows, macOS, and Linux process/window control;
- CPU, memory, GPU, temperature, battery, storage, and network telemetry;
- filesystem read-only inspection;
- notification and calendar providers;
- browser launch and controlled browser session;
- audio input/output;
- display and input devices;
- optional Android/iOS bridges;
- GPU rendering and surface presentation.

An adapter may return `unsupported`, `permission-denied`, `stale`, `timeout`, or `error`; it must not fabricate a value or silently fall back to a fake implementation.

## IPC and data contracts

Use a small versioned binary or length-delimited protocol over local domain sockets, named pipes, or loopback transport. JSON may remain a diagnostic/debug representation, but it should not be the only contract for privileged calls.

Every message contains:

```text
Header {
  protocolVersion
  messageType
  requestId
  sessionId
  monotonicTime
  wallTime
  payloadLength
  integrityTag
}
```

The bridge must enforce maximum sizes, timeouts, backpressure, cancellation, replay protection, and compatibility negotiation. The UI is an untrusted client even when it runs in the same process group.

Recommended message families:

- `HELLO / CAPABILITIES / READY`;
- `TELEMETRY_SNAPSHOT / TELEMETRY_ERROR`;
- `COMMAND_INTENT / ACTION_PLAN`;
- `POLICY_REQUEST / POLICY_DECISION`;
- `APPROVAL_REQUEST / APPROVAL_RECEIPT`;
- `ACTION_START / ACTION_PROGRESS / ACTION_CANCEL / ACTION_RESULT`;
- `VERIFY_REQUEST / VERIFY_RESULT`;
- `EVIDENCE_APPEND / EVIDENCE_QUERY`;
- `HEALTH / DEGRADED / BLOCKED / SHUTDOWN`.

## Rendering architecture

Mercury’s native core must not depend on the HUD to remain correct. Rendering is a subscriber to state, not the source of truth.

The renderer should have three possible frontends:

1. **Native diagnostic frontend:** a minimal platform surface used to prove the core without Flutter or a browser.
2. **WebGL/GLSL frontend:** the existing Liquid Glass route for spatial materials, globe/rings, parallax, scanlines, and shader diagnostics.
3. **Flutter/mobile frontend:** an adapter for recovered mobile/native capabilities after its toolchain, ABI, model, and device evidence are complete.

The scene receives immutable state snapshots and evidence references. It never decides whether a command succeeded. Every visual status is derived from an explicit state enum, not from animation completion.

The rendering budget should be declared per device class. The frame loop must be isolated from telemetry and action workers, use bounded queues, and drop visual frames rather than blocking privileged operations.

## Evidence ledger

The ledger is append-only and hash-linked. It records enough information to reproduce the claim without exposing secrets:

```text
EvidenceRecord {
  recordId
  previousHash
  claimType
  sourceCommit
  componentVersion
  environment
  requestId
  observedAt
  freshnessUntil
  inputDigest
  outputDigest
  status
  redactedDetails
}
```

The ledger must distinguish `observed`, `verified`, `inferred`, `simulated`, `not-run`, `unknown`, and `blocked`. A Merkle root or signature is useful only when the underlying records, trust anchor, custody, and verification procedure are retained.

## Memory, threading, and resource rules

The bare-metal ethos requires explicit budgets:

- fixed upper bounds for IPC messages, queues, logs, and telemetry buffers;
- ownership rules for every native allocation;
- no cross-thread mutable state without a named synchronization contract;
- cancellation points for every potentially blocking operation;
- watchdogs for adapters and model calls;
- thermal, memory, and battery telemetry for long-running sessions;
- deterministic shutdown and evidence flush;
- no unbounded retries;
- no hidden network request from a local-only capability.

Mercury may use worker threads for parsing, rendering preparation, telemetry, and action execution, but the policy and evidence transitions must remain serialized or use a deterministic event order.

## Security model

The threat model treats the UI, plugins, model output, remote phone, external providers, and stale telemetry as potentially untrusted.

Required controls:

- least-privilege OS processes;
- capability-scoped tokens rather than ambient authority;
- explicit approvals with expiry and nonce;
- secure storage for secrets and pairing keys;
- redaction before evidence persistence;
- signed or authenticated IPC where process boundaries require it;
- replay and confused-deputy protection;
- visible control state during desktop automation;
- immediate abort path;
- deny-by-default behavior when policy or evidence is missing;
- dependency and supply-chain inventory.

“No frameworks” does not mean “no cryptography” or “roll your own primitives.” Use audited cryptographic libraries for primitives, while owning the protocol, key lifecycle, scope, and verification contracts.

## Build and repository structure

A practical repository split is:

```text
liquidos/
  core/                 # policy, capability kernel, state machine, evidence
  protocol/             # versioned schemas, codecs, compatibility tests
  supervisor/           # process lifecycle and health
  adapters/
    os-windows/
    os-macos/
    os-linux/
    telemetry/
    audio/
    browser/
    mobile/
  render/
    native-diagnostic/
    webgl-liquid-glass/
    flutter-bridge/
  personas/
    serenity-policy/
    mercury-planner/
  storage/              # ledger, encrypted local state, migrations
  tests/
    unit/
    property/
    integration/
    runtime/
    adversarial/
  evidence/             # manifests and retained runtime records
  tools/                # generators, replay, inspection, benchmarks
```

The current React/TypeScript/Vite and recovered Flutter/Dart assets can be retained as frontends or recovery evidence, but the core contracts should not be defined by either frontend. Any framework-bound route must be labeled adapter, not authority.

## Testing strategy

The test ladder is deliberately hostile to visual illusion:

1. **Protocol tests:** malformed messages, version negotiation, size limits, replay, cancellation, and backpressure.
2. **Core tests:** capability resolution, policy decisions, risk classification, state transitions, and deterministic event ordering.
3. **Adapter tests:** real OS calls where available plus explicit unsupported/denied/timeout paths.
4. **Ledger tests:** hash chaining, redaction, restart recovery, corruption detection, and independent verification.
5. **Renderer tests:** shader compile/link, context loss, resource failure, reduced motion, accessibility semantics, and frame budgets.
6. **Runtime tests:** real browser, native, and device runs tied to commit, environment, route, and logs.
7. **Adversarial tests:** stale telemetry, fake success, revoked approval, malicious model output, crashed adapter, lost network, and user cancellation.

Structural checks prove structure. They do not prove Flutter execution, native ABI loading, model inference, GPU behavior, cryptographic custody, or Protocol 600 benchmarks.

## Phased delivery

### M0 — Kernel proof

Deliver the native supervisor, protocol codec, capability registry, policy decision type, action state machine, evidence record, and a read-only `system.status` command. Exit only when the complete request-to-evidence path works without a UI framework.

### M1 — Mercury terminal

Add the Mercury planner, Serenity policy evaluator, approval flow, and native diagnostic frontend. Demonstrate one read-only action and one reversible action with real verification and retained evidence.

### M2 — Liquid Glass frontend

Attach the WebGL/GLSL surface. Add the globe, rings, telemetry cards, dual-agent plan/policy display, and state-driven materials. Prove that rendering is downstream of verified state.

### M3 — Platform adapters

Add OS telemetry, window/application control, filesystem inspection, audio, notifications, and controlled browser operations one capability at a time. Each adapter ships with permission, failure, and verification tests.

### M4 — Flutter/native bridge

Only after recovering the missing lockfiles, platform trees, native libraries, ABI contracts, model artifacts, and toolchains, attach the Flutter/mobile layer. Keep its status partial or blocked until compilation and device evidence exist.

### M5 — Evidence-bound release

Run cross-browser/device, performance, security, supply-chain, cryptographic, and recovery tests. Publish a reviewable candidate with exact non-claims and no production designation until all required gates pass.

## Definition of done for Mercury S.I.

Mercury S.I. is not “done” when the HUD looks alive. It is done for a capability only when the capability has a versioned contract, a real adapter, scoped authorization, cancellation, observed effect, independent verification, retained evidence, and a declared runtime environment.

The visual standard remains cinematic. The engineering standard is stricter: no framework may hide the authority path, no animation may stand in for execution, no number may stand in for telemetry truth, and no cryptographic or native claim may exist without its source and runtime evidence.
