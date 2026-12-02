# LiquidOS kernel bootstrap

This crate is the first native, framework-independent slice of the LiquidOS capability kernel.

## Implemented

- 96-byte MSIPC/1.0 header encode/decode.
- Big-endian fixed-width fields, magic/version/length/reserved validation.
- CRC-32C header integrity and HMAC-SHA-256 frame authentication hook.
- Bounded bump arena for request-local allocations.
- Zero-copy `FrameRef<'a>` payload borrowing from the transport buffer.
- Deterministic CBOR subset with canonical integer widths, ascending map keys, bounded nesting, borrowed byte/text values, and strict trailing-byte rejection.
- Authenticated HELLO/WELCOME payloads with schema IDs, role identity, protocol overlap, nonce freshness, capability digest binding, and HMAC proofs.
- HKDF-style session-key derivation from bootstrap secret plus client/server nonces.
- Capability-authorized bounded IPC ring buffer with fixed slots, producer/consumer leases, epoch rotation, and zero-copy payload views.
- Asynchronous notification primitive with bit masks, blocking waits, Waker futures, cancellation-by-drop, and data/space/closed/error events.
- Native diagnostic executable with no UI framework.

## Explicit boundary

This is a user-space capability-kernel bootstrap, not a privileged operating-system kernel. It does not install a driver, bypass OS permissions, or claim production readiness. The transport supervisor, process-identity binding, full CBOR schema registry for every message, OS capability adapters, and host-runtime scheduling remain subsequent slices.

The ring is a bounded mutex-backed SPSC-style queue: it provides zero-copy payload views and capability checks, but it is not yet a lock-free shared-memory ring and does not claim wait-free behavior. The bump arena is bounded scratch memory; it is not a replacement for Rust’s global allocator and intentionally provides no deallocation API. Reset occurs only at request/session boundaries.

The attached audit note previously classified native Rust crates as `PENDING_HOST_COMPILER`. This crate now has local verification evidence for the current source: formatting, 12 unit tests, Clippy with warnings denied, and the optimized diagnostic bootstrap all pass. That result does not establish cross-platform, lock-free, physical-device, or production acceptance.

## Build and test

Local verification command sequence:

```bash
cargo fmt --check
cargo test --locked
cargo clippy --all-targets --all-features -- -D warnings
cargo run --release
```

Before any operational claim, retain compiler version, dependency lockfile, source commit, command output, race/concurrency evidence, and runtime environment in the evidence ledger.
