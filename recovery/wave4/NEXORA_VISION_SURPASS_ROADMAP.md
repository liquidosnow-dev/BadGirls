# LiquidOS Vision-Surpass Roadmap

**Reference video:** [NEXORA JARVIS YouTube Short](https://youtube.com/shorts/-8ZRXYM7Qaw?si=Z1omy5IyndegeUMi)

## Strategic conclusion

The Short presents a compelling cinematic desktop overlay: a central rotating JARVIS globe, cyan telemetry, weather and notifications, a command bar, glitch activation, and a dark studio presentation. It does not prove that the command bar executes actions, that the metrics are live, that the surface replaces the OS shell, or that the interface is more than a polished dashboard.

LiquidOS should preserve the emotional impact while adding the missing trust layer: live source-bound telemetry, permissioned actions, visible planning, execution verification, recovery states, native capability reporting, and evidence that can survive review. Historical JARVIS Rainmeter skins demonstrate the visual-dashboard baseline, while real assistant implementations add privileged backends, operators, approvals, pairing, and step-by-step verification. [1] [2] [3] [4]

## What to surpass

The reference has five perceptual strengths: instant transformation, many facts visible at one glance, diegetic futurism, a central intelligence cue, and a low-friction command promise. The first four are visual and emotional. The fifth is where LiquidOS creates a defensible advantage: every command should show what it understood, what it is allowed to do, what it will change, what happened, and how the result was verified.

## Target product definition

Build LiquidOS as a **permissioned spatial operating surface**, not a decorative shell. It has three planes:

- **Presentation plane:** Flutter or the existing React/WebGL surface renders the HUD, Liquid Glass materials, transitions, controls, accessibility states, and evidence badges.
- **Capability plane:** a local service exposes telemetry, filesystem, browser, desktop, notification, audio, and device capabilities through typed versioned IPC. It owns privileged operations and never trusts UI text as authorization.
- **Evidence plane:** every telemetry snapshot, command plan, approval, action result, and runtime probe carries source, timestamp, freshness, status, and hashes. The UI cannot display verified success without an evidence record.

## Narrative layer: Serenity S.I. and Mercury S.I.

The original two-woman terminal image becomes the human and visual anchor for LiquidOS. The system should not present one generic “JARVIS.” It should present two distinct sovereign intelligences operating from the same evidence-bound LiquidOS core.

**Serenity S.I.** is the calm assurance intelligence. She governs context, safety, provenance, permissions, explanation, recovery, and the question “Should this happen?” Her visual language is stable glass, measured motion, cool cyan/green verification, and a composed terminal posture.

**Mercury S.I.** is the rapid orchestration intelligence. She governs routing, transformation, execution sequencing, telemetry correlation, and the question “How can this happen efficiently?” Her visual language is kinetic glass, directional motion, electric blue/violet accents, and responsive terminal activity.

These are complementary roles, not two unrestricted agents. Both operate through the same capability registry, approval broker, action executor, verifier, and evidence ledger. Mercury may propose or prepare an action, but Serenity’s policy layer can require clarification, approval, downgrade, or refusal. Neither persona may turn simulated state into verified truth.

The terminal becomes a **dual-agent negotiation surface**: Mercury’s proposed plan appears beside Serenity’s evidence and policy assessment, while the user remains the final authority. The visual payoff is stronger than a single omniscient orb because speed and judgment become legible as separate but coordinated roles.

### Canonical interaction pattern

1. The user speaks or types into the shared terminal.
2. Mercury parses the request and assembles a proposed action graph.
3. Serenity checks capability, scope, freshness, privacy, and risk.
4. The terminal shows the plan, expected effects, required approval, and available evidence.
5. The user authorizes, edits, rejects, or asks for an explanation.
6. Mercury executes through the capability plane.
7. Serenity verifies the result and records the evidence.
8. Both agents remain visible during failure, cancellation, or degraded operation.

The two women at their terminals should anchor the presentation’s opening and closing frames. The NEXORA-inspired HUD becomes the in-world interface around their workstations, while the LiquidOS core is represented by the shared spatial glass environment between them. Serenity and Mercury must correspond to real state changes, not decorative avatars.

“Bad Terminal” can serve as a working episode, scene, or presentation title if that is the intended creative label. The line about losing the stake and betting enough should remain dramatic dialogue or thematic copy, not a promise of gambling, financial return, or guaranteed success. Its product translation is that consequential actions require proportionate authorization, visible risk, and an explicit understanding of what is at stake.

## Exact implementation sequence

### Phase 0 — Freeze the vision contract

Define target devices, operating systems, overlay-versus-shell boundary, privacy model, offline behavior, latency targets, reduced-motion behavior, and the minimum command set before adding effects.

Create these shared types: `TelemetrySnapshot` with metric, value, unit, source, time, freshness, confidence, status, and error; `CommandIntent`; `ActionPlan`; `ApprovalReceipt`; `ActionResult`; `RuntimeEvidence`; and `CapabilityDescriptor`.

**Gate:** no UI label may say “live,” “verified,” “secure,” “native,” or “AI executed” unless a supporting record exists.

### Phase 1 — Build the cinematic activation shell

Implement the state machine `dormant → activating → probing → ready → executing → completed`, with `degraded`, `blocked`, `cancelled`, and `recovering` paths.

Build the overlay host, glitch/particle/chromatic-aberration activation, central orb/globe, radial rings, telemetry rail, context rail, command composer, system log, global status pill, reduced-motion mode, and high-contrast mode. Use the existing Liquid Glass WebGL renderer for actual canvas rendering and expose performance diagnostics only in diagnostic mode.

**Gate:** activation is reproducible, cancellable, keyboard navigable, and meets the declared frame-rate floor. A failed probe shows `unknown` or `blocked`, never a completed-looking dashboard.

### Phase 2 — Replace decorative telemetry with source-bound telemetry

Create adapters for CPU, memory, GPU where supported, temperature, network, battery, storage, process/application state, clock, locale, weather, and notifications. Each adapter returns `TelemetrySnapshot`, not a bare number, and records adapter version, sampling interval, source time, permissions, freshness, and failure behavior.

Use a bounded local sampling buffer so the UI cannot block collection. Animate only between valid observations. Show value age, source, and status on demand.

**Gate:** fixture replay and independent OS comparison prove that stale, missing, malformed, and permission-denied samples never render as current truth.

### Phase 3 — Turn the command bar into a safe action plane

Use this pipeline: capture input; parse typed intent; resolve capabilities; produce a readable plan; classify risk; request approval; execute through a privileged local service; observe the expected effect; mark verified, failed, blocked, or unknown; append an audit event; and expose cancellation.

Start with a narrow allowlist: open an application, show a file, read a metric, set a timer, change a visual preference, and open a URL. Do not begin with arbitrary shell execution, credential use, deletion, or outbound messaging.

Components include the parser and schema validator, capability registry, approval dialog, local action broker, progress/abort bar, effect verifier, append-only audit log, and redacted diagnostic viewer.

**Gate:** “Open Spotify” shows the parsed intent, required capability, approval, action result, and verification record. Timeout or simulated completion cannot become success.

### Phase 4 — Add spatial depth and material intelligence

Use separate foreground, midground, and background planes; pointer/device-orientation parallax; state-driven orb motion; bounded glow, refraction, dispersion, and roughness controls; spatial notification emergence; focus mode; and semantic colors for available, attention, blocked, active reasoning, and unknown states.

Use GLSL for glow, scanlines, aberration, depth haze, and compositing. Version shader inputs and bind runtime evidence to the shader/build commit, renderer, and limits.

**Gate:** real browser/device evidence records shader compile/link, resource upload, control response, pointer response, and frame budget. Unsupported GPU behavior remains unknown.

### Phase 5 — Recover and package Flutter/native capabilities

Keep the recovered Flutter/Dart tree separate until its build graph is complete. Recover exact Flutter/Dart metadata, `pubspec.lock`, Android/iOS trees, Gradle/CocoaPods/CMake/JNI configuration, native sources, ABI headers and symbols, ownership/threading/error contracts, model manifests and bytes, hardware probes, physical-device lanes, and retained logs.

Expose native capability as `available`, `unavailable`, `blocked`, or `unknown`. A fallback tokenizer, delayed canned response, or path-only model load is not local inference evidence.

**Gate:** `flutter pub get`, `flutter analyze --fatal-infos`, Flutter tests, native builds, ABI calls, model loading, cancellation, error paths, and physical-device execution pass with provenance-bound artifacts.

### Phase 6 — Make Protocol 600 executable if its source is recovered

Recover the authoritative corpus before implementing a “600” badge. Define stable node IDs, complete payloads, cycle/pillar schema, typed AST/tuple representation, formulas and inputs, pinned extraction source, URL/input manifest, benchmark driver, raw payloads, timing/token/byte/environment logs, independent Merkle computation, trust anchor, and physical release-set manifest.

Validators must fail closed on missing nodes, duplicates, incomplete formulas, mismatched counts, and unverifiable benchmarks. Story fixtures and taxonomy summaries remain separate evidence classes.

**Gate:** node count, allocation, formulas, compaction, latency, and physical-suite output are recomputable from retained source and raw inputs. Otherwise status remains `BLOCKED` or `UNKNOWN`.

### Phase 7 — Add multimodal and remote control carefully

Only after local action verification works, add push-to-talk, wake word, explicitly declared transcription, interruptible TTS, screenshot/OCR input, signed phone pairing, screen streaming, separate remote approvals, expiry, revocation, and a visible control bar.

**Gate:** revoke pairing, lose network, deny permission, interrupt speech, and cancel an in-flight task. Each path fails closed and explains its state.

### Phase 8 — Validate, package, and release

Run static/type/build checks; unit, parity, hardening, property, and chaos suites; browser/WebGL runtime evidence; Flutter/native and physical-device lanes; protocol validation; accessibility and reduced-motion checks; performance, memory, thermal, and battery measurements; dependency/license/SBOM review; hosted CI; and baseline-to-head PR review.

Publish `PASS`, `FAIL`, `NOT RUN`, `UNKNOWN`, and `BLOCKED` statuses with limitations. The cinematic demo cannot substitute for operational evidence.

## Component contract table

| Component | Responsibility | Interface / contract | Dependencies | Acceptance test |
|---|---|---|---|---|
| Overlay shell | Window lifecycle, focus, activation, close, escape, fallback | `ShellState`, `FocusEvent`, `CloseReason` | Flutter/desktop host or Vite/WebGL shell; OS window APIs | Open, focus, escape, close, and recover on each target OS |
| WebGL material renderer | Globe, rings, glass, glow, scanlines, aberration, depth | `RenderFrame`, bounded uniforms, shader/build version | WebGL2/GLSL ES 3.00, GPU limits, assets | Context, shader compile/link, upload, pointer response, frame budget |
| Telemetry sampler | Collect metrics without blocking UI | `TelemetrySnapshot` | OS APIs, permissions, bounded sampling buffer | Fixture replay and independent OS comparison; stale data is unknown |
| Capability registry | Declare actual environment capability | `CapabilityDescriptor` | Platform probes, permissions, native manifests | Consistent available/unavailable/blocked/unknown status |
| Command planner | Produce typed, explainable steps | `CommandIntent → ActionPlan` | Schema validator, model/router, allowlist | Deterministic fixtures; ambiguity is rejected or clarified |
| Approval broker | Scope and authorize risky actions | `ApprovalReceipt` with expiry, nonce, scope | Identity and secure local storage | Expired, replayed, wrong-scope, revoked receipts fail closed |
| Action executor | Perform authorized operations | `ActionRequest → ActionResult` | Privileged service, OS adapters, cancellation | Denied, timed-out, and cancelled actions are non-success |
| Effect verifier | Confirm intended effect occurred | `ExpectedEffect → VerificationResult` | OS observation APIs | False-positive and timeout fixtures are rejected |
| Evidence ledger | Preserve metric/action provenance | Append-only `EvidenceRecord` | Storage, clock, hashing, redaction | Records survive restart and link to source/build |
| Flutter/native bridge | Expose native capability safely | Versioned ABI/FFI contract | Flutter toolchain, platform trees, libraries, models | Compile, symbol call, model load, cancellation, device evidence |
| Remote pairing | Constrained phone control | Signed envelope with scope, nonce, expiry | Pairing store, transport, revocation | Replay, revoke, network loss, and out-of-scope requests fail |
| Accessibility layer | Operate without cinematic motion | Semantic labels, keyboard map, contrast, reduced motion | Flutter/DOM and OS accessibility APIs | Keyboard-only, screen-reader, contrast, reduced-motion checks |
| Performance/evidence harness | Measure quality and runtime truth | `RuntimeEvidence` | Browser/device runners, CI, artifact storage | Results reproduce with commit, device, route, and logs |

## Persona acceptance criteria

Serenity and Mercury have distinct roles, colors, motion signatures, and copy style, but share one versioned capability/evidence contract. A plan cannot execute merely because Mercury proposed it. Serenity cannot claim approval or verification without a real receipt or verifier result. The user can identify who proposed, governed, executed, and verified each step. Failure states preserve both perspectives, and reduced-motion, screen-reader, and text-only modes preserve persona identity through labels and status text.

## Current evidence-bound status

Wave 4 records support Chromium-only WebGL context-loss resilience and hosted Ubuntu TypeScript/Bun CI, but not cross-browser or physical-GPU acceptance. The recovered Flutter/Dart set is external-copied source with structural/Python verifier results; it is not Flutter compilation, native ABI loading, model inference, or device evidence. Protocol 600 remains blocked because its authoritative corpus, formulas, benchmark inputs/logs, and physical release set are absent. Cryptographic trust remains partial/blocked without an independent trust anchor and durable release ledger.

## Success definition

LiquidOS surpasses the reference when it preserves cinematic clarity while proving, in a declared environment, that metrics are fresh, actions are permissioned and verified, visual state reflects reality, native capabilities are honestly reported, and protocol claims are recomputable from recovered source. A more impressive animation without those properties is only a more impressive skin.

## Completeness and provenance note

This roadmap is a planning artifact, not a claim that the whole accessible project history or any external DeepSeek history has been fully recovered. It uses the supplied Short analysis, named recovery reports, current status matrix, and cross-validated product references. A full ten-category history audit still requires a complete accessible task-history export, attachment inventory, checkout manifest, and retained command/CI evidence. Unresolved items therefore remain `summary-only`, `claim-only`, `configured-not-run`, or `blocked` where appropriate.

## References

[1]: https://youtube.com/shorts/-8ZRXYM7Qaw?si=Z1omy5IyndegeUMi "NEXORA JARVIS YouTube Short"
[2]: https://visualskins.com/skin/jrvis-shield-os "J.A.R.V.I.S. + S.H.I.E.L.D. OS Rainmeter Theme"
[3]: https://github.com/AnaaySampat/jarvis-windows "J.A.R.V.I.S. for Windows open-source desktop assistant"
[4]: https://apps.microsoft.com/detail/9n3tk5s1s8kk?hl=en-US&gl=TZ "JARVIS Hologram Microsoft Store listing"
[5]: https://ui.jarv.is/components "JARVIS UI component reference"
