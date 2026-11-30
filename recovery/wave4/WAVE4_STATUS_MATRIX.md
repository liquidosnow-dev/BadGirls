# Wave 4 Status Matrix

| Workstream | Status | Evidence | Remaining blocker |
|---|---|---|---|
| W4-01 WebGL context-loss resilience | PASS — tested Chromium sandbox | `WEBGL_RESILIENCE_ACCEPTANCE.md`, `../evidence/browser-console-wave4-resilience.txt` | Cross-browser/device, memory-pressure and physical GPU lanes absent |
| W4-02 Flutter/mobile/native | PARTIAL SOURCE RECOVERY / BLOCKED | `FLUTTER_NATIVE_PROTOCOL600_RECOVERY.md`, `../external/flutter-native/RECOVERED_SOURCE_MANIFEST.json`, recovered external Flutter/Dart tree; Python verifier 17 checks passed | No lockfile, Flutter/Dart toolchain, platform/native build tree, native ABI/library/model artifacts, Dart execution, or device evidence |
| W4-03 Protocol 600 | BLOCKED | `FLUTTER_NATIVE_PROTOCOL600_RECOVERY.md`, `../wave3/01-protocol600-recovery.md`, `../protocol600-taxonomy.json`; recovered story fixtures are explicitly not Protocol 600 records | Authoritative 600-node corpus, schemas/formulas, Firecrawl inputs/source/logs, benchmark artifacts, and physical release set absent |
| W4-04 Cryptographic trust | PARTIAL / BLOCKED | Local JCS/Ed25519/Merkle tests; fail-closed UI repair | No independent trust anchor, custody proof, durable production ledger, or release signature |
| W4-05 Hosted CI | PASS — candidate workflow and contract verified | `HOSTED_CI_ACCEPTANCE.md`, successful runs 46526962364, 46527087228, and 46527092532 | Acceptance is limited to the hosted Ubuntu `bun run ci` contract |
| W4-06 Cross-browser/performance | NOT RUN / UNKNOWN | Chromium-only runtime evidence | Firefox, Safari, Android, iOS and physical GPU lanes absent; capability/performance matrix incomplete |
| W4-07 Security/supply chain | NOT RUN / PARTIAL | Existing hardening/parity/chaos outputs; recovered Flutter dependency declaration has no lockfile | Full dependency vulnerability/license/SBOM and enterprise boundary review not completed |
| W4-08 Independent red team | BLOCKED | `00-subprocess-dispatch-blocker.md` | Required independent workers could not spawn because session returned `creditNotEnough` |

**Release verdict:** No production acceptance. The candidate has locally and hosted-verified web/TypeScript CI plus Chromium-only WebGL evidence and a partial, provenance-preserved Flutter/Dart source recovery. Critical Flutter/native operational acceptance, Protocol 600 source recovery, cryptographic trust, cross-browser/device, supply-chain and independent-review gates remain open.
