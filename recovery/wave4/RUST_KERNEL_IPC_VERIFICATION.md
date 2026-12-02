# LiquidOS Kernel IPC Verification

**Scope:** current `liquidos-kernel` source tree
**Verification time:** 2026-12-02 01:42:08 UTC
**Toolchain:** rustc 1.97.1 (8bab26f4f 2026-07-14), cargo 1.97.1 (c980f4866 2026-06-30)

## Commands and results

```text
$ cargo fmt --check
PASS

$ cargo test --locked
PASS — 12 passed, 0 failed

$ cargo clippy --all-targets --all-features -- -D warnings
PASS

$ cargo run --release
PASS
LiquidOS capability kernel ready: state=Ready, arena=262144 bytes
LiquidOS capability kernel stopped: state=Stopped
```

## Covered tests

- Deterministic CBOR canonical integer and map-key behavior.
- Non-canonical CBOR rejection.
- HELLO/WELCOME authentication round trip.
- Altered HELLO proof rejection.
- Bounded arena behavior.
- Frame payload borrowing.
- Capability scope and channel binding.
- Capability epoch rotation and stale-token rejection.
- Zero-copy ring write/read path.
- Blocking notification delivery.
- Unrelated notification masking.
- Header round trip and CRC validation.

## Limits

This is local source/build/runtime evidence for the current Linux-like sandbox. It does not establish lock-free behavior, wait-free scheduling, cross-platform transport behavior, multi-process shared-memory operation, physical-device behavior, fuzz resistance, race-detector results, or production readiness. The ring is bounded and mutex-backed; the payload view is zero-copy within the process-owned slot storage.
