# Wave 3 Security / Cryptography Audit — Workstream 05

- **Repository:** `/tmp/BadGirls-independent`
- **Baseline:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`
- **Workstream:** `05-security-cryptography`
- **Audit mode:** read-only; no source files, commits, credentials, deployment, or attachments changed
- **Report classification:** `FAIL` for release/security acceptance; local primitive tests are green, but trust-root, public-registry, durable-ledger, and Flutter interoperability evidence is incomplete

## Executive conclusion

The checkout contains real TypeScript, Python, and Dart-shaped implementations for JCS-like canonicalization, domain-separated SHA-256 Merkle trees, Ed25519 verification, key-ring state, and bounded replay guards. Fresh local commands verify the TypeScript and Python lanes: `npm run lint` exit 0, `npm test` exit 0 with 33 passing tests, `npm run test:parity` exit 0, and the deterministic chaos runner exit 0 with 8/8 scenarios passing. These are **verified-local** results for the tested scope only.

The implementation does not establish a production trust boundary. The server key ring, signing slots, replay map, and rotation state are process-memory only (`server.ts:47-66`, `server.ts:318-400`); the documented default is an ephemeral Ed25519 key when the seed is absent (`server.ts:25-42`, `.env.example`). There is no public key registry, external trust-root confirmation, certificate/registry fetch, OpenTimestamps or equivalent anchor, append-only durable attestation ledger, or independently verifiable telemetry broadcast. The UI computes a Merkle root from React state (`src/App.tsx:70-207`) and labels entries `L5_VERIFIED` without invoking the stage-transition function or independently verifying signatures. The server health and rotation responses report `revokedKeyIds: []` even after revocation (`server.ts:306-315`, `server.ts:374-399`). These are material defects, not merely unrun checks.

The Dart lane is **blocked** rather than passed: no `pubspec.yaml`, Dart lockfile, Flutter project, or installed `dart`/`flutter` toolchain exists in this checkout. The Dart source is therefore path-backed current checkout, but its parity test is **configured-not-run / blocked**. Cross-runtime source also has potentially important untested differences in number serialization, parser strictness, and replay binding (details below).

## Evidence vocabulary used

- **Verified-local:** directly inspected in this checkout or freshly executed here with retained command result and exit code.
- **Claim-only:** asserted by documentation, UI text, prior report, or attachment without independently repeatable source/execution evidence.
- **Configured-not-run:** present in source/CI but not executed in this audit.
- **Blocked:** execution or acceptance prevented by missing toolchain, manifest, service, or trust artifact.
- **Simulated:** deterministic/mock/UI behavior that resembles production behavior but does not prove the production boundary.
- **Unknown:** cannot be established from accessible local evidence.

## Baseline and provenance evidence

### Verified-local

- `git rev-parse HEAD` returned `10d08ce92c4245a2f5a4971f3100f8d68086e42f` (exit 0).
- `git show -s --format='%H %P %s' 10d08ce...` identified parent `4c2b42dffaf915479208077cc4db29e99831e676` and commit subject `feat(liquid-glass): ship evidence-backed material laboratory` (exit 0).
- Initial status was `## main...origin/main` with only untracked `recovery/wave3/`; no tracked source modifications were made by this audit.
- Security-relevant SHA-256 values at inspection time:
  - `src/domain/attestation.ts`: not separately emitted in the initial hash command; source is baseline checkout-current.
  - `mercurysi_core.py`: `70dc033dbd3c5a8efec85418e2de7034f753b093a25228935cdcec6d06ea522b`
  - `tests/attestation.py`: `b8bbbe24e3c65fbe76b698093179cf6dc7e51b8ffa43f78ba2c28505b7403fca`
  - `tests/test_parity.py`: `9ab76272e900ac4f012915f14aec599bd0ae5991463ad720cc62e2d1c2777528`
  - `tests/test_python_hardening.py`: `72b50c4e6bec65fab166132f3db4547266be47eb0ac72877fa9d0012a983d1aa`
  - `lib/domain/attestation.dart` and `lib/domain/ed25519_verifier.dart`: inspected as baseline checkout-current; Dart toolchain unavailable.
- Existing `recovery/CRYPTO_AUDIT.md` is a prior summary, not fresh command evidence. Its assertions about earlier execution are retained as **claim-only/history summary** unless reproduced below.

## Implementation findings

### 1. JCS / canonicalization

**Verified-local source:**

- TypeScript parser and serializer: `src/domain/attestation.ts:89-266`.
  - Rejects duplicate object keys, trailing tokens, non-finite JSON numbers, cycles, unsupported values, and nesting over `MAX_JCS_DEPTH = 64`.
  - Sorts object keys using explicit UTF-16 code-unit comparison (`:80-87`, `:255-260`).
  - Omits object properties whose value is `undefined`; converts undefined array elements to `null` (`:246-262`).
- Python implementations: `tests/attestation.py:18-47` and `mercurysi_core.py:234-279`.
- Dart parser/serializer: `lib/domain/attestation.dart:21-196`.
- Shared golden vectors: `tests/fixtures/golden_vectors.json:1-55`, including nested ordering, Unicode ordering, and safe integer/negative-zero cases.

**Verified-local tests:** `npm test` includes JCS depth/duplicate/cycle checks and passed 33/33; `npm run test:parity` passed Python vectors; chaos passed duplicate/depth and 60 seeded permutation/tamper rounds. These establish tested-scope behavior, not full RFC 8785 conformance.

**Interoperability gaps / defects:**

- **Potential JCS numeric drift — UNKNOWN / untested.** Python uses `repr(float).replace('e+', 'e')` (`mercurysi_core.py:257-264`, `tests/attestation.py:24-35`), while Dart uses `jsonEncode(value)` (`lib/domain/attestation.dart:170-179`) and TypeScript uses `JSON.stringify` (`src/domain/attestation.ts:229-234`). The vectors do not cover exponent thresholds, shortest-round-trip edge cases, or all RFC 8785 IEEE-754 cases. No Dart execution was possible.
- **Dart JSON string parser is weaker than the TypeScript parser — verified-local source defect.** `lib/domain/attestation.dart:37-80` decodes escapes manually but does not reject unescaped control characters and accepts UTF-16 `\\u` code units without explicit surrogate-pair validation. This can create acceptance/canonicalization differences for malformed or unusual JSON input.
- **Dart map key coercion can change object identity — verified-local source defect.** `lib/domain/attestation.dart:186-193` converts all map keys to strings, potentially collapsing distinct non-string keys. JSON objects should be string-keyed at the parsing boundary; no test proves this cannot affect externally supplied dynamic maps.
- **Python/Merkle raw-string heuristic is not a protocol contract — verified-local source defect.** `mercurysi_core.py:292-297` and `:319-323` treat any string beginning with `{` as already canonical, whereas the TypeScript API accepts canonical payload strings directly. Inputs such as a non-canonical JSON object string beginning with `{` are hashed verbatim; there is no explicit protocol-level `canonical bytes` versus `JSON value` type distinction.

### 2. Merkle construction and proof verification

**Verified-local source:**

- TypeScript leaf hash is `SHA-256(0x00 || UTF-8(canonicalPayload))` and internal node hash is `SHA-256(0x01 || leftDigest || rightDigest)`: `src/domain/attestation.ts:300-321`.
- Odd nodes are self-paired: `:340-347`; inclusion proof extraction and fail-closed verification are `:363-407`.
- Python parity implementation: `tests/attestation.py:48-103`; core implementation: `mercurysi_core.py:288-334`.
- Dart implementation: `lib/domain/attestation.dart:198-286`, with matching prefixes and odd-node self-pairing.

**Verified-local results:** TypeScript unit tests, Python parity, and chaos tests cover empty/single/3/4/5-leaf fixtures, inclusion proofs, malformed proof hashes, and tampered leaves. All executed checks passed.

**Trust limitations:**

- **No append-only ledger root is persisted or externally anchored — verified-local absence.** `src/App.tsx:70-207` stores `auditEntries`, Merkle levels, and root only in React memory. A reload loses the ledger. `src/domain/attestation.ts:39-42` says the root is “ready for OTS anchoring,” not anchored. No OTS/registry/anchor implementation was found in tracked files.
- **Root is recomputed from mutable client state — verified-local design defect.** `src/App.tsx:200-207` rebuilds the root whenever the in-memory array changes; no signed checkpoint, monotonic durable sequence, previous-root linkage, or server-side append authorization is enforced.
- **UI status is not an independent verification result — verified-local design defect.** `src/App.tsx:110-122` creates entries with `stage: 'L5_VERIFIED'` even when server signing fails and fallback values are used. On fallback, `signatureHex = leafHash`, `publicKeyHex = 'local_offline_session'`, and `signedMessage = leafHash` (`:84-108`, `:153-181`); that is a digest placeholder, not an Ed25519 signature. `AttestationView` displays the ledger but no call to `verifyAttestation` is made for each entry.

### 3. Ed25519, key lifecycle, and trust root

**Verified-local source:**

- TypeScript verifier accepts raw 32-byte or Ed25519 SPKI DER public keys and 64-byte signatures: `src/domain/attestation.ts:504-612`.
- TypeScript key ring supports active/grace/revoked entries and key-to-public-key matching: `:424-466`.
- Dart verifier and key ring: `lib/domain/ed25519_verifier.dart:6-42`, `:87-177`.
- Python signer/verifier: `mercurysi_core.py:337-425`.

**Verified-local tests:** TypeScript Ed25519 signing/verifying, key rotation/revocation, challenge-bound nonce, replay, clock skew, raw/SPKI forms, and Python SPKI compatibility all passed in the executed suites.

**Critical lifecycle/trust defects:**

1. **Ephemeral key default — verified-local.** `server.ts:25-42` generates a new key pair when `ATTESTATION_ED25519_SEED_HEX` is absent; `.env.example` explicitly leaves that seed empty. `server.ts:37-39` only warns in production. Restarting the process changes the signing identity without a durable registry update or continuity proof.
2. **In-memory key ring/signing slots — verified-local.** `server.ts:47-66` creates `serverKeyRing` and `signingSlots` at process start. Rotation at `:374-400` is lost on restart; no persistent key version, HSM/KMS binding, audit record, or signed rotation certificate exists.
3. **Public registry/trust root absent — verified-local absence.** The server exposes the current public key in `/api/health` and signing responses (`server.ts:306-315`, `:352-367`), but there is no pinned root, signed registry document, certificate chain, quorum, or external trust source. A caller is told whatever key the current process emits.
4. **Revocation reporting is incorrect — verified-local defect.** `/api/health` always returns `revokedKeyIds: []` (`server.ts:314`), and `/api/attestation/rotate` also returns `revokedKeyIds: []` (`:395-399`) even when `revokePrevious` is true and `serverKeyRing.revokeKey(activeKeyId)` executes at `:391-393`. Consumers cannot reconstruct revocation state from these APIs.
5. **Rotation authorization is environment-dependent and weak in non-production — verified-local defect.** The admin header is mandatory only when `IS_PROD` is true (`server.ts:374-378`). In development/test mode the rotation endpoint is unauthenticated. Even in production, the admin token is a shared environment string, not a signed control-plane authorization or auditable operator identity.
6. **Signing endpoint can mint signatures for arbitrary caller-provided hashes — verified-local design risk.** `/api/attestation/sign` validates format only (`server.ts:319-327`); it does not bind `payloadHash` to a server-recorded canonical payload, sequence, case, root, or authenticated principal. This may be acceptable as a narrowly scoped signer service, but it is not sufficient evidence of authoritative application attestation.
7. **Replay storage is process-local — verified-local.** `serverReplayGuard` is instantiated in memory (`server.ts:66`) and bounded eviction occurs in `src/domain/attestation.ts:471-501`. Replay protection resets on restart and is not shared across replicas. Python has a SQLite nonce table (`mercurysi_core.py:127-137`, `:209-224`), but the active TypeScript server does not use it.
8. **Dart replay binding is weaker than TypeScript — verified-local source defect.** TypeScript requires a challenge-form message when a replay guard is provided (`src/domain/attestation.ts:561-576`). Dart only calls the replay guard when separate `nonce`, `timestampMs`, and `replayGuard` arguments are supplied (`lib/domain/ed25519_verifier.dart:107-112`); a caller can provide a challenge-form `signedMessage` without those fields and receive signature verification without replay enforcement. The Dart verifier also does not compare a supplied `signedMessage`’s hash prefix to `payloadHashHex`.

### 4. Replay, revocation, and append-only semantics

**Verified-local:** TypeScript and Python unit/chaos checks reject duplicate nonces within one guard instance, reject timestamps outside a 5-minute window, and reject revoked key IDs. SQLite tests verify atomic rollback, nonce duplicate insertion, WAL contention, and integrity checks in `tests/test_python_hardening.py:47-94`.

**Not established / defects:**

- The SQLite implementation is a persistence helper, not the active web ledger. It stores `choice_history` and `attestation_nonces`, but no signed audit-entry table, canonical payload, signature, public key ID, Merkle root/checkpoint, prior-root pointer, or immutable sequence is persisted (`mercurysi_core.py:84-137`, `:196-224`).
- `choice_history.id INTEGER PRIMARY KEY AUTOINCREMENT` is append-oriented but not cryptographically append-only: there is no hash chain, authorization, tamper-evident checkpoint, or deletion/audit policy (`mercurysi_core.py:110-124`, `:196-207`).
- Browser storage tests cover rollback/corruption quarantine, but the application’s active `App.tsx` attestation array is separate from the storage adapter. This is **verified-local architecture mismatch**, not evidence of durable attestation.
- Replay guards evict oldest entries at capacity (`src/domain/attestation.ts:495-499`, Dart `:79-82`, Python `:374-377`), so replay safety is bounded and time/process dependent. The bound is documented in code but no distributed or durable replay contract exists.

### 5. Dart / TypeScript interoperability

| Area | Local evidence | Classification / result |
|---|---|---|
| JCS nested key ordering, Unicode fixtures, null/array basics | `tests/fixtures/golden_vectors.json`; Python and TypeScript tests | **Verified-local PASS** for covered vectors |
| Merkle 0x00/0x01 prefixes and odd self-pairing | `src/domain/attestation.ts`, `lib/domain/attestation.dart`, Python equivalents; parity tests | **Verified-local PASS** for covered vectors |
| Ed25519 SPKI/raw key forms | TS/Python executed; Dart source inspected | **Partial verified-local; Dart configured-not-run** |
| Challenge message binding | TS checks hash prefix and requires challenge when replay guard exists; Dart does not | **Verified-local interoperability/security gap** |
| Exact RFC 8785 number serialization | No complete cross-runtime edge corpus; Dart not run | **Unknown / blocked** |
| Malformed JSON/control chars/surrogates | TS strict parser and Dart hand parser differ in strictness | **Verified-local source gap; untested runtime parity** |
| Flutter package/build/dependency resolution | No `pubspec.yaml`; no Flutter/Dart binary | **Blocked** |

## Public registry, trust root, and ledger inventory

| Required control | Actual local artifact | Evidence status | Defect / gap |
|---|---|---|---|
| Public key registry | `/api/health` current `attestationPublicKeyHex` and in-memory `serverKeyRing` | **Verified-local, not a registry** | No signed/pinned external registry, historical keys, revocation publication, or continuity proof |
| Trust root | None found in tracked source/config | **Unknown / absent locally** | No root key, certificate chain, KMS/HSM trust, or independent verifier anchor |
| Append-only ledger | React `auditEntries`; Python SQLite `choice_history` | **Verified-local but not append-only cryptographic ledger** | In-memory UI state; SQLite lacks signed audit records/hash chain/immutable checkpoint |
| Replay/revocation state | TS process map; Dart/Python local guards | **Verified-local bounded controls** | Reset on process restart; no distributed persistence; Dart binding gap |
| External Merkle anchor | No OTS/registry/telemetry implementation | **Blocked / absent** | “Ready for OTS anchoring” is claim-only, not an anchor |
| Telemetry broadcast | UI-only display and local runtime telemetry | **Simulated/local display** | No authoritative broadcast or independently verifiable receipt |

## Test and command evidence

All commands were run from `/tmp/BadGirls-independent` on the baseline checkout. Exit codes are included exactly where executed:

1. `git status --short --branch` — exit **0**; baseline branch clean except pre-existing untracked `recovery/wave3/`.
2. `git rev-parse HEAD` — exit **0**; returned `10d08ce92c4245a2f5a4971f3100f8d68086e42f`.
3. `git show -s --format='%H %P %s' 10d08ce92c4245a2f5a4971f3100f8d68086e42f` — exit **0**.
4. `npm run lint` — exit **0**; `tsc --noEmit`.
5. `npm test` — exit **0**; 33 tests passed, 0 failed, 0 skipped.
6. `npm run test:parity` — exit **0**; `ALL PARITY & CRYPTO CHECKS PASSED` and `PYTHON HARDENING & WAL CHAOS TESTS PASSED`.
7. `npm run test:chaos -- --seed=42 --timeout-ms=8000 --max-cases=120` — exit **0**; 8/8 scenarios passed. Note npm appended the arguments to the existing script, resulting in duplicated CLI flags; the runner still reported seed 42, timeout 8000 ms, maxCases 120.
8. `command -v flutter` — exit **1** (not installed).
9. `command -v dart` — exit **1** (not installed).
10. Conditional Dart/Flutter test attempt — no test started; output `NO_DART_OR_FLUTTER_TOOLCHAIN`.
11. `[ -f pubspec.yaml ]` — false; output `ROOT_PUBSPEC_ABSENT`.

The `.github/workflows/ci.yml` Flutter job is conditional on `hashFiles('pubspec.yaml') != ''` (`:42-56`), and its status job explicitly reports Flutter validation NOT RUN when the manifest is absent (`:58-73`). Thus CI configuration confirms the gap; it does not provide a Flutter pass.

## Defect register

| ID | Severity | Defect | Evidence | Classification |
|---|---|---|---|---|
| SEC-01 | Critical | No public registry or trust-root anchor for attestation keys | No registry/anchor implementation; `server.ts:306-315` only exposes current process key | Verified-local absence / blocked acceptance |
| SEC-02 | Critical | Attestation key defaults to ephemeral process identity | `server.ts:25-42`; `.env.example` seed empty | Verified-local |
| SEC-03 | Critical | UI marks unsigned digest fallback as `L5_VERIFIED` | `src/App.tsx:84-108`, `:110-122`, `:153-181` | Verified-local |
| SEC-04 | High | Revocation API always reports an empty list | `server.ts:314`, `:395-399` | Verified-local |
| SEC-05 | High | Rotation endpoint is unauthenticated outside production | `server.ts:374-378` | Verified-local |
| SEC-06 | High | Replay state is process-local and resets on restart/replica change | `server.ts:66`; `src/domain/attestation.ts:471-501` | Verified-local |
| SEC-07 | High | No durable signed audit ledger, previous-root chain, or immutable checkpoint | `src/App.tsx:70-207`; `mercurysi_core.py:84-137` | Verified-local absence |
| SEC-08 | High | Dart verifier can bypass replay binding when challenge is supplied without separate nonce fields | `lib/domain/ed25519_verifier.dart:91-130` | Verified-local source defect |
| SEC-09 | Medium | Dart strict JSON parser and number handling not proven interoperable with TS/Python | `lib/domain/attestation.dart:37-80`, `:163-195`; no Dart run | Unknown / blocked |
| SEC-10 | Medium | Python core uses heuristic raw JSON string handling rather than typed canonical payload boundary | `mercurysi_core.py:292-297`, `:319-323` | Verified-local source risk |
| SEC-11 | High | Flutter source exists without build manifest, lockfile, dependencies, or executable test lane | no `pubspec.yaml`; `test/parity_test.dart` | Blocked / configured-not-run |
| SEC-12 | Medium | “OTS anchoring,” registry confirmation, and telemetry claims are UI/docs only | `src/domain/attestation.ts:39-42`; `recovery/CRYPTO_AUDIT.md` | Claim-only / simulated |

## Overall status and required remediation

**Status: FAIL.** Local cryptographic primitive checks pass for the tested TypeScript/Python scope, but release-level acceptance must remain failed until at least the following are supplied and independently rerun:

1. A durable, signed public-key registry with a pinned trust root and historical key/revocation records.
2. Persistent key custody/rotation (KMS/HSM or equivalent), signed rotation metadata, and restart/replica continuity tests.
3. A server-side append-only attestation ledger containing canonical payload bytes, sequence, previous-root linkage, key ID, signature, and durable Merkle checkpoints.
4. Removal of the unsigned digest fallback from any verified state; offline mode must be explicitly unverified or use a locally verifiable provisioned key.
5. Durable/distributed nonce replay storage with a documented eviction and clock policy.
6. A root Flutter project (`pubspec.yaml`, lockfile, package dependencies) and a working Dart/Flutter toolchain; then run analyzer and `flutter test test/parity_test.dart`.
7. Cross-runtime RFC 8785 number/parser vectors, including exponent boundaries, surrogate/control-character rejection, and challenge/replay interoperability.
8. Fresh evidence for an external anchor/registry lookup and independently verifiable telemetry receipt. Existing UI, prior summaries, and attachment claims must remain **claim-only**, **simulated**, or **blocked** until those artifacts exist.

## Audit non-actions

No code, config, credential, attachment, commit, push, deployment, or tracked repository content was modified. The requested report itself was newly written at the specified untracked recovery path.
