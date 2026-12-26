# StoryCore / Mercurysi Operational Contract & Security Matrix

This document records the cross-runtime security boundaries, failure modes, explicit fallbacks, and regression test suites across TypeScript, Python, and Flutter (`ultimate-seeded-templet-1` path).

## 1. Multimodal Lab & Local FFI (`LocalLLMServiceImpl`)
- **UI Flow**: Multimodal Lab (`src/components/MultimodalLabView.tsx`) exposes the **Model Settings** modal (`role="dialog"`), letting operators pick local GGUF presets or custom paths, set `nCtx` (`128..16384`), quantization (`Q4_K_M`, `Q5_K_M`, `Q8_0`), and threads (`1..16`), and invoke `LocalLLMServiceImpl.loadModel(modelPath, { contextWindow: nCtx, quantization, threads })`.
- **Fail-Closed Boundaries**:
  - Path traversal (`..`) and ASCII control chars (`\r`, `\n`, `\0`) rejected immediately in `loadModel`.
  - Out-of-range `nCtx` (`< 128` or `> 32768` or non-finite) rejected before allocation.
  - Concurrent streams while `status === 'streaming'` rejected; `cancelInference()` and `AbortSignal` synchronously clear the SPSC ring buffer and abort the worker.

## 2. Failure-Mode, Security Boundary & Regression Matrix

| Area | Edge / Failure Mode | Security Boundary & Expected Result | Recovery / Fallback | Regression Test |
|---|---|---|---|---|
| **Crypto & JCS Parity** | Duplicate keys, UTF-16 surrogate ordering (`\uD83D\uDE00` vs `\uE000`), `-0`, `NaN`/`Inf`, depth `> 64`, odd-leaf Merkle hashing, tampered digest, key rotation/revocation | Fail-closed: reject duplicate JSON keys & non-finite/deep payloads; duplicate odd Merkle leaf (`hashNode(left, left)`); reject revoked/replayed/skewed Ed25519 proofs | Re-anchor against `tests/fixtures/golden_vectors.json` | `src/domain/parity.test.ts`, `src/domain/chaosAndAdversarial.test.ts`, `tests/test_parity.py`, `test/parity_test.dart` |
| **BYOK & Brain Routing** | Missing/malformed keys (`<12` chars, whitespace/CRLF), `401`/`403` vs `429`/`5xx`, timeouts, cancellation, error redaction | Fail-closed on `401`/`403` and malformed BYOK headers (`server.ts`); `scrubSecrets` redacts `AIza...`, `sk-...`, `Bearer ...`, query secret params everywhere | `GeminiBridgeClient.chatWithFallback` invokes explicit local archive fallback only on availability faults (`503`/`504`/`CircuitBreaker open`) | `src/lib/byokVault.test.ts`, `src/domain/chaosAndAdversarial.test.ts`, `server.ts` |
| **Resilience & Abuse Controls** | Replay nonce reuse, clock skew `> 5m`, concurrent flood, upstream hang | Server `/api/attestation/sign` returns `409` on replay; bounded concurrency semaphore (`24`) returns `503`; `CircuitBreaker` opens cleanly; `SIGTERM`/`SIGINT` drains listener | Exponential retry on transient `429`/`503` within retry budget; half-open probe after cooldown | `src/domain/chaosAndAdversarial.test.ts`, `tests/test_python_hardening.py` |
| **Storage & Integrity** | Corrupt JSON in `localStorage`, interrupted multi-key writes, SQLite WAL contention, migration `v1 -> v2`, duplicate unlock/nonce replay | Atomic transactions roll back mid-write failures; corrupt keys quarantined cleanly; `ON CONFLICT DO NOTHING` preserves discovery timestamps | `BrowserLocalStorageAdapter` falls back to `InMemoryStorageAdapter` with explicit `StorageHealthReport`; SQLite retries lock contention with backoff | `tests/test_python_hardening.py`, `src/domain/storyEngine.test.ts` |
| **GenUI & URI Safety** | Disallowed widget types, `javascript:`/`vbscript:`/`file:`/`data:text/html`, `java%2573cript:` obfuscation, embedded `user:pass@`, loopback/private/metadata SSRF, `> 32` items / `65KB` payloads | Strict allowlist of 4 catalog cards; `validateSafeUri` requires `https:` (blocks private IPv4/IPv6 & `169.254.169.254`); strip `<`, `>`, and control chars | Untrusted cards/URIs rejected cleanly with diagnostic reason without crashing valid siblings | `tests/test_parity.py`, `src/domain/genUiCatalog.test.ts`, `test/parity_test.dart` |
| **UI & Platform Fallbacks** | `prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-contrast`, `accessibleNavigation`, Impeller/shader blur unavailable, Keychain `PlatformException` | Render opaque high-contrast containers when shader blur or accessibility flags trigger; never throw unredacted Keychain errors | `MercurysiBrainRouter` records `VaultAccessStatus(available: false)` cleanly and degrades to server/offline capability | `src/index.css`, `lib/ui/widgets/liquid_glass.dart`, `lib/domain/mercurysi_brain.dart` |

## 3. Reproducible Verification Commands
```bash
npm run lint
npm run build
npm run test
npm run test:parity
npm run test:chaos -- --seed=42 --timeout-ms=8000 --max-cases=120
```

## 4. Skill Intelligence Database (Skill Registry)
- **Boundary**: `POST /api/skills/ingest` accepts only user-provided Markdown skill files and CSV
  spreadsheets. Skill text is parsed and stored as data; it is never executed and links are never
  followed. `repository_connector` sources are rejected in the MVP. See
  [docs/SKILL_REGISTRY_MVP.md](docs/SKILL_REGISTRY_MVP.md).
- **Storage**: SQLite (`node:sqlite` on Node.js, `bun:sqlite` on Bun) via
  `SKILL_REGISTRY_DB_PATH` (default `data/skill-registry.db`). Tables: `skill_sources`,
  `skills_registry`, `skill_artifacts`, plus `skill_source_snapshots` and `skill_review_queue`.
- **Integrity**: SHA-256 digest is computed over the normalized instruction body. Unchanged
  current content returns `duplicate_skipped` with no new artifact. New content appends an
  immutable artifact; reverting to an older digest reuses that artifact. Unique key:
  `(skill_id, content_sha256)`.
- **Review**: Malformed YAML, missing name/body, missing provenance, ambiguous names, and
  unreadable spreadsheets are retained with validation notes and open review queue entries.
- **Limits**: 200 ingest items, 512 KB per item, 5 MB total content, 500 CSV rows per file.
  Registry routes share the 120 requests/minute limiter; JSON body cap is 6 MB.
- **Regression tests**: `src/domain/skillRegistry.test.ts`, `src/tests/skillRegistryStore.test.ts`,
  `src/tests/skillRegistryApi.test.ts`.
