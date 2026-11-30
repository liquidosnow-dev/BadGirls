# Security and Cryptography Audit

## Current implementation evidence

The TypeScript implementation in `src/domain/attestation.ts` defines the staged lifecycle `L0_NOT_RUN` through `L5_VERIFIED`, enforces sequential transitions, rejects duplicate JSON keys and excessive nesting, canonicalizes JSON deterministically, and uses domain-separated Merkle hashing. The Dart implementation in `lib/domain/attestation.dart` contains corresponding duplicate-key parsing, canonicalization, leaf prefix `0x00`, internal-node prefix `0x01`, and odd-node self-pairing logic.

The existing repository evidence includes parity, Python hardening, Ed25519 verification, replay/revocation, URI/GenUI boundaries, and 8/8 chaos scenarios. These are fresh local execution results from the prior milestone and are retained in the acceptance report and test output history available in the task context.

## Protocol 600 comparison

| Claim | Current evidence | Result |
|---|---|---|
| RFC 8785-style canonicalization | TypeScript and Dart implementations plus parity tests | PASS for tested fixtures; full RFC conformance not independently proven |
| Duplicate-key rejection | TypeScript/Dart parsers and tests | PASS for tested cases |
| Ed25519 signatures | Existing verifier and parity tests | PASS for tested cases |
| Domain-separated Merkle construction | Prefixes and parity/chaos tests | PASS for tested cases |
| Fail-closed stage transitions | `advanceAttestationStage` and unit tests | PASS for tested transitions |
| Key custody/public registry | Server/session key code exists; public registry anchor absent | BLOCKED |
| Append-only audit ledger | Local audit structures exist; enterprise durability/immutability not established | NOT VERIFIED |
| Final telemetry broadcast | No authoritative registry/telemetry implementation found | MISSING |
| Protocol 600 physical Merkle root | Attachment-only claim | NOT VERIFIED |

## Security boundary

A hash is not a signature, a signature is not a public registry confirmation, and an application display is not independent attestation. The current evidence supports the tested local cryptographic primitives; it does not support the attachment’s final enterprise `VERIFIED` anchor.
