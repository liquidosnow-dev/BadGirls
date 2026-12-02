# Deployment-Readiness Assessment & Verification Record

- **Assessment Date**: `2026-12-02 UTC` (Generated at `2026-12-02T04:15:39Z`)
- **Repository**: `/tmp/BadGirls-wave3-repair`
- **Branch**: `wave3/evidence-provenance-repair`
- **Baseline / HEAD**: `b254c57738049600034afce5db6f50564413f376` (`fcb33ea`)
- **Remote Alignment**: `1	0`
- **External Deployment**: `none performed`

## Executive Verdict

- **Enterprise / Production Release**: **`BLOCKED / NOT READY`**
- **Local Compiler Launch & Web Local-Review**: **`READY`**

The repository is a defensible web local-review candidate and the newly recovered Rust capability kernel is a local-verified candidate, but neither is a production release. The passing checks establish only the local scopes stated below.

## 1. Passed Local Verification Scopes (`PASS`)

1. **Web Server Packaging Defect Repair (`server.js` Bundle)**:
   - **Defect**: Original production `start` script ran `node server.ts`, failing before startup because Node could not resolve extensionless TypeScript imports.
   - **Fix**: Build pipeline now emits an ignored `server.js` bundle and `start` executes that bundle.
   - **Probe Status**: ``server.js` (`sha256=d33c701b04046169c7b3510f8a47f008f87bc1891aa73dee0985e5ab8b0bcdb7`)` (locally verified; remains uncommitted).
2. **Protocol 600 Corpus, Schema v1.0.0 & Causal DAG Integrity**:
   - Verified `600` nodes (`P600-N000`..`P600-N599`) and `1139` acyclic causal `depends_on` edges against `protocol_600/schemas/node_v1.schema.json` (`sha256=0bbe0f3b73547e11b2d996a900effb42dceb241b094e8df0e72d69350948c774`).
3. **Cross-Runtime Cryptographic Parity (Python 3 <-> Rust `std` Zero-Deps)**:
   - Python (`python/build_corpus_and_gate6.py`) and Rust (`bin/gate6_verifier`) produced identical binary Merkle root `3e028d9751bc36b4cfa607a5a011e236de450587ecbae6d1d3f2bcd839a544ec`.
4. **Fail-Closed Tamper & Drift Rejection**:
   - Isolated single-field mutation on `P600-N342.json` was rejected with non-zero exit status by both runtimes (`python_gate6=PASS`, `rust_gate6=PASS`, `cargo_orchestrator_release=BUILT_AND_VERIFIED`).

## 2. Explicitly Unverified & Blocked Enterprise Scopes

Passing the local checks above **does not** establish:

- Flutter / mobile execution
- Native ABI compatibility across production architectures
- Physical-device behavior
- Cross-browser GPU acceptance
- Protocol 600 runtime semantic completeness beyond structural/Merkle corpus verification
- Hardware/HSM cryptographic custody and signing key ceremony
- Durable production trust, supply-chain approval, or independent security review
- Clean committed git working tree (`server.js` bundle + newly materialized Protocol 600 artifacts remain uncommitted)

## 3. Locked Non-Corpus Artifact Checksums (SHA-256)

| Artifact Path | SHA-256 |
| :--- | :--- |
| `bin/gate6_verifier` | `53b8707ccf2d900246baac72f70e05d44c8162d3673026ec6cdd0814962a97f8` |
| `crates/orchestrator/Cargo.toml` | `1582c867c619a9e04533ecba5aedd4ea487b048a9afd1345682e666f1bc5fde0` |
| `crates/orchestrator/build.rs` | `02914d820b8a19fb7517367bcf613a93aafed560f39ff5f13cad246d2c55fdc5` |
| `crates/orchestrator/src/gate6_guard.rs` | `d2c61d2ee0690903fc7593da6775b82818ab596f6066a3ab1cc9ad958b20672b` |
| `crates/orchestrator/src/lib.rs` | `6434a85c67154a8df1cbd5c0c740ae96ac42533b8d6ed0a5c8026b815e5b4441` |
| `crates/orchestrator/src/main.rs` | `5e86e7fa4563f50f8841e46a3abedae5c360bf53b0a951a4038b4edd2d10f5d7` |
| `crates/orchestrator/target/release/orchestrator_boot_guard` | `6c2225843602d5f75ffb62681ed1d8807756ba87f48dadb43af9633acc55931e` |
| `protocol_600/CORPUS_MANIFEST_V1.json` | `f2ecbc2eab41349a12be48165201de9721f11d8378de1c21e49e9e1cefa4cbfe` |
| `protocol_600/schemas/node_v1.schema.json` | `6204fecfec693422d3fb29ab7649e680d620d0ec98dadb1aba7b32560256e1b6` |
| `python/attestation_fsm.py` | `e6f43280af9de1ebe4403d32d8a9bfd730e21226afe5bf4dc2a1e849c45ae3be` |
| `python/build_corpus_and_gate6.py` | `9ae5b1801ad97b5f88587f39ff5537e639ac37c5bb9d52f0c042fdb022bd1411` |
| `rust/gate6_verifier.rs` | `5a1d0d0d64d8ab324ea3c4e66dba94446b68cdf8db4b28671a2e6311e84a9715` |

## 4. Compiler Launch Handoff Commands

```bash
# 1. Verify Python S4 -> S5 FSM seal with Rust parity lock
P600_WORKSPACE=. python3 python/attestation_fsm.py

# 2. Verify standalone zero-dependency Rust Gate 6 binary
./bin/gate6_verifier --workspace .

# 3. Launch Rust orchestrator boot guard pinned to Merkle root
P600_PINNED_MERKLE_ROOT=3e028d9751bc36b4cfa607a5a011e236de450587ecbae6d1d3f2bcd839a544ec ./crates/orchestrator/target/release/orchestrator_boot_guard
```
