# Mercury–Serenity IPC Protocol

**Specification:** MSIPC/1.0
**Status:** Proposed implementation contract
**Transport:** local Unix domain socket, Windows named pipe, or loopback TCP; the wire codec is transport-independent
**Byte order:** big-endian network order for all fixed-width integers
**Payload codec:** deterministic CBOR-style typed values with a project-owned schema registry; no indefinite-length items, duplicate map keys, floating-point NaN, or unbounded strings/arrays

## 1. Purpose and authority model

MSIPC carries commands and evidence between the presentation client, Mercury S.I., Serenity S.I., and the LiquidOS capability kernel. It does not grant authority by itself. The capability kernel remains the only component permitted to invoke privileged operating-system adapters.

The roles are:

- **CLIENT:** HUD, native diagnostic terminal, Flutter adapter, or test harness.
- **MERCURY:** intent parser, planner, router, and execution coordinator.
- **SERENITY:** policy, safety, privacy, provenance, approval, and recovery authority.
- **KERNEL:** capability registry, adapter dispatcher, verifier, and evidence ledger.
- **SUPERVISOR:** process/session bootstrap, health, limits, and shutdown.

Mercury may submit an intent and propose an action plan. Serenity may allow, narrow, deny, or require approval. The kernel may execute only a plan that carries a valid Serenity decision and, when required, a valid approval receipt.

## 2. Transport profile

The preferred local endpoints are:

```text
Linux/macOS:  $XDG_RUNTIME_DIR/liquidos/kernel.sock
Windows:      \\.\pipe\liquidos-kernel-v1
Loopback:     127.0.0.1:<ephemeral-port> with OS/process authentication
```

The transport must provide an ordered, reliable byte stream. Datagram transport is not supported by MSIPC/1.0. A transport adapter must report peer identity and local/remote status to the supervisor.

The codec imposes its own limits:

```text
MAX_HEADER_BYTES       = 96
MAX_PAYLOAD_BYTES      = 1,048,576
MAX_FRAME_BYTES        = 1,048,688  # 96 + payload + 16-byte tag
MAX_IN_FLIGHT_REQUESTS = 256 per session
MAX_STREAMS            = 64 per session
MAX_STRING_BYTES       = 65,536
MAX_ARRAY_ITEMS        = 4,096
MAX_MAP_ITEMS          = 512
MAX_NESTING_DEPTH      = 32
MAX_DEADLINE_AHEAD_NS  = 300,000,000,000  # 5 minutes
```

The implementation must reject values above these limits before allocating proportional memory.

## 3. Frame format

Each frame consists of a 96-byte header, a payload, and a 16-byte authentication trailer:

```text
+----------------------+ offset 0
| fixed header 96 B    |
+----------------------+ offset 96
| payload N B          |
+----------------------+ offset 96 + N
| auth tag 16 B        |
+----------------------+
```

`payload_len` in the header is N. The receiver must read exactly `96 + N + 16` bytes before decoding. No bytes may be silently ignored after a frame.

### 3.1 Fixed header

All integer fields use big-endian encoding. `u8`, `u16`, `u32`, and `u64` are unsigned. UUID fields are 16 raw bytes in RFC 9562 network order. Reserved fields must be zero when sent and rejected if non-zero unless a future version explicitly assigns them.

| Offset | Size | Field | Meaning |
|---:|---:|---|---|
| 0 | 4 | `magic` | ASCII `MSIP` (`0x4d534950`) |
| 4 | 1 | `major` | Protocol major; `1` for MSIPC/1.0 |
| 5 | 1 | `minor` | Protocol minor; `0` initially |
| 6 | 1 | `header_words` | Header size divided by 8; must be `12` |
| 7 | 1 | `flags` | Frame flags defined below |
| 8 | 2 | `message_type` | Message code, unsigned |
| 10 | 1 | `codec` | `1` = deterministic CBOR-style payload |
| 11 | 1 | `header_flags` | Must be zero in 1.0 |
| 12 | 2 | `header_len` | Must be `96` |
| 14 | 2 | `reserved0` | Must be zero |
| 16 | 4 | `payload_len` | Payload bytes, `0..MAX_PAYLOAD_BYTES` |
| 20 | 4 | `stream_id` | Logical stream; `0` is control stream |
| 24 | 8 | `sequence` | Monotonic per-session frame sequence |
| 32 | 16 | `request_id` | Correlation UUID; zero for unsolicited session control |
| 48 | 16 | `session_id` | Session UUID; zero only in `HELLO` |
| 64 | 4 | `sender_id` | Assigned role/process ID |
| 68 | 4 | `reserved1` | Must be zero |
| 72 | 8 | `sent_mono_ns` | Sender monotonic timestamp |
| 80 | 8 | `deadline_mono_ns` | Absolute deadline; zero means no deadline |
| 88 | 4 | `header_crc32c` | CRC-32C over bytes 0–87 with this field treated as zero |
| 92 | 4 | `reserved2` | Must be zero |

The 16-byte trailer is `HMAC-SHA-256(session_key, header_with_crc_zero || payload)[:16]`. The trailer is mandatory after session establishment. During `HELLO`, the session key is not yet available; the transport’s authenticated local endpoint and bootstrap credential protect the handshake.

### 3.2 Flags

| Bit | Name | Meaning |
|---:|---|---|
| 0 | `REQUEST` | Sender expects a reply or terminal result |
| 1 | `RESPONSE` | Frame replies to a request with the same `request_id` |
| 2 | `EVENT` | Unsolicited event or subscription update |
| 3 | `ERROR` | Payload is an `ErrorPayload` or contains an error status |
| 4 | `ACK_REQUIRED` | Receiver must send an acknowledgement before processing continues |
| 5 | `CANCEL` | Frame requests cancellation of the referenced request/stream |
| 6 | `END_STREAM` | No more frames will be sent on this stream |
| 7 | `REPLAY` | Replay/test mode; never accepted by a production session |

Exactly one of `REQUEST`, `RESPONSE`, or `EVENT` must be set for ordinary messages. `CANCEL` may be combined with `REQUEST`. `ERROR` may be combined with `RESPONSE` or `EVENT`. A production receiver rejects `REPLAY`.

## 4. Payload encoding

Payloads use deterministic CBOR-style values with a schema ID as the first field in the top-level map:

```text
{
  0: uint schema_id,
  1: uint schema_version,
  2: map body
}
```

Canonical rules:

- map keys are unsigned integers in ascending numeric order;
- strings are UTF-8 and limited to `MAX_STRING_BYTES`;
- timestamps are signed decimal nanoseconds or RFC 3339 strings only where a human-readable value is required;
- binary values are byte strings with explicit length;
- no duplicate keys, indefinite-length containers, NaN, Infinity, or implicit nulls;
- unknown optional fields may be ignored only when the schema marks them optional;
- unknown required fields, missing required fields, and wrong types are protocol errors;
- schema evolution is additive within a minor version and breaking only with a major version.

For a strict bare-metal implementation, the project may implement only the required deterministic subset rather than importing a full general-purpose serialization framework. Cryptographic primitives must use an audited library.

## 5. Role and session bootstrap

### 5.1 HELLO: client or service → supervisor/kernel

`message_type = 0x0001`, `REQUEST`, `session_id = 0`, `request_id != 0`.

```text
schema_id: 1
body:
  0: role                 # CLIENT, MERCURY, SERENITY, KERNEL, SUPERVISOR
  1: process_name
  2: process_version
  3: supported_major_min
  4: supported_major_max
  5: supported_minor_max
  6: supported_codecs      # [1]
  7: requested_capabilities
  8: pid_or_native_identity
  9: nonce                 # 32-byte bootstrap nonce
 10: evidence_mode         # none, diagnostic, full
```

The receiver validates transport identity, process identity, protocol range, nonce freshness, and requested role. A client cannot claim `KERNEL` or `SERENITY` merely by writing the role string.

### 5.2 WELCOME: supervisor/kernel → peer

`message_type = 0x0002`, `RESPONSE`.

```text
schema_id: 2
body:
  0: session_id            # 16-byte UUID, also placed in future headers
  1: assigned_sender_id
  2: selected_major
  3: selected_minor
  4: selected_codec
  5: session_nonce         # 32 bytes
  6: max_payload
  7: heartbeat_interval_ms
  8: capability_digest
  9: policy_digest
 10: server_time
```

The session key is derived from an OS-protected bootstrap secret and both nonces using HKDF-SHA-256. The bootstrap secret must never appear in a frame. If the transport cannot provide an authenticated local identity, the session remains `UNTRUSTED` and cannot execute privileged actions.

### 5.3 READY and health

After `WELCOME`, the peer sends `READY` (`0x0003`) with its loaded component hashes and health state. The kernel responds with the accepted capability set. `READY` is not proof that every capability is operational; each descriptor has its own status.

## 6. Message registry

| Code | Name | Direction | Purpose |
|---:|---|---|---|
| `0x0001` | `HELLO` | peer → supervisor | Negotiate session |
| `0x0002` | `WELCOME` | supervisor → peer | Establish session |
| `0x0003` | `READY` | peer → supervisor | Report component readiness |
| `0x0004` | `GOODBYE` | either | Graceful shutdown |
| `0x0010` | `CAPABILITY_QUERY` | client/Serenity → kernel | Request capability descriptors |
| `0x0011` | `CAPABILITY_LIST` | kernel → requester | Return descriptors |
| `0x0020` | `INTENT_SUBMIT` | client → Mercury | Submit user intent |
| `0x0021` | `PLAN_PROPOSED` | Mercury → client/Serenity | Show typed plan |
| `0x0022` | `POLICY_EVALUATE` | Mercury → Serenity | Request policy decision |
| `0x0023` | `POLICY_DECISION` | Serenity → Mercury/kernel | Allow, deny, narrow, or require approval |
| `0x0024` | `APPROVAL_REQUEST` | Serenity → client | Ask user for authorization |
| `0x0025` | `APPROVAL_GRANT` | client → Serenity | Return scoped receipt |
| `0x0030` | `ACTION_START` | Mercury → kernel | Begin authorized step |
| `0x0031` | `ACTION_PROGRESS` | kernel → client/Mercury | Report progress |
| `0x0032` | `ACTION_CANCEL` | client/Serenity → kernel | Cancel request |
| `0x0033` | `ACTION_RESULT` | kernel → Mercury/Serenity | Report operation result |
| `0x0040` | `VERIFY_REQUEST` | Serenity/kernel | Request effect verification |
| `0x0041` | `VERIFY_RESULT` | verifier → Serenity/kernel | Report observed effect |
| `0x0050` | `TELEMETRY_SUBSCRIBE` | client → kernel | Subscribe to metrics |
| `0x0051` | `TELEMETRY_UPDATE` | kernel → subscriber | Send timestamped snapshots |
| `0x0052` | `TELEMETRY_UNSUBSCRIBE` | client → kernel | End subscription |
| `0x0060` | `EVIDENCE_APPEND` | kernel/Serenity → ledger | Append evidence record |
| `0x0061` | `EVIDENCE_ACK` | ledger → sender | Confirm persistence/hash |
| `0x0070` | `ERROR` | either | Structured protocol error |
| `0x0071` | `PING` | either | Liveness and deadline test |
| `0x0072` | `PONG` | either | Liveness reply |
| `0x0073` | `FLOW_CONTROL` | receiver → sender | Backpressure/window update |

## 7. Core message schemas

### 7.1 INTENT_SUBMIT

```text
schema_id: 100
body:
  0: intent_id             # UUID
  1: input_kind            # text, voice_transcript, structured
  2: raw_input             # redacted or encrypted according to policy
  3: locale
  4: requested_mode        # explain, preview, execute
  5: client_context_digest
  6: user_presence         # present, remote, unknown
  7: requested_deadline
```

Mercury replies with `PLAN_PROPOSED` and never directly starts a privileged action from `INTENT_SUBMIT`.

### 7.2 PLAN_PROPOSED

```text
schema_id: 101
body:
  0: intent_id
  1: plan_id
  2: planner_version
  3: summary
  4: steps: [
       {
         0: step_id,
         1: capability_id,
         2: input_digest,
         3: risk_class,
         4: expected_effect,
         5: timeout_ms,
         6: reversible,
         7: requires_approval
       }
     ]
  5: required_capabilities
  6: plan_digest
  7: status                 # draft, ambiguous, unsupported, ready
```

### 7.3 POLICY_DECISION

```text
schema_id: 102
body:
  0: plan_id
  1: decision              # allow, allow_with_approval, deny, unknown, degrade
  2: policy_version
  3: allowed_steps
  4: denied_steps
  5: reasons: [reason_code]
  6: required_evidence: [evidence_type]
  7: approval_scope
  8: expires_at
  9: decision_digest
```

A decision of `allow` is sufficient only for read-only actions. `allow_with_approval` requires `APPROVAL_GRANT`. `unknown` and `deny` are terminal for the current plan.

### 7.4 APPROVAL_GRANT

```text
schema_id: 103
body:
  0: plan_id
  1: approval_id
  2: subject_id
  3: capability_scope
  4: step_scope
  5: issued_at
  6: expires_at
  7: nonce
  8: confirmation_method
  9: receipt_signature_or_mac
```

A receipt is single-use unless the policy explicitly sets a bounded repeat count. The kernel rejects expired, replayed, wrong-plan, wrong-scope, or wrong-session receipts.

### 7.5 ACTION_START

```text
schema_id: 110
body:
  0: plan_id
  1: step_id
  2: capability_id
  3: input
  4: input_digest
  5: approval_id_or_null
  6: idempotency_key
  7: expected_effect
  8: timeout_ms
  9: cancellation_token
```

The kernel validates the plan digest, policy decision, approval, capability descriptor, deadline, and idempotency key before invoking the adapter.

### 7.6 ACTION_PROGRESS and ACTION_RESULT

```text
ACTION_PROGRESS schema_id: 111
body:
  0: plan_id
  1: step_id
  2: state                 # queued, running, waiting, cancelling
  3: percent_or_null
  4: safe_status_text
  5: observed_digest

ACTION_RESULT schema_id: 112
body:
  0: plan_id
  1: step_id
  2: state                 # completed, failed, cancelled, timed_out, blocked
  3: adapter_status
  4: result_digest
  5: observed_effect_digest_or_null
  6: evidence_ids
  7: reversible_state
  8: error_code_or_null
```

`completed` means the adapter returned. It does not mean the requested effect was verified. Verification is represented separately by `VERIFY_RESULT`.

### 7.7 VERIFY_RESULT

```text
schema_id: 121
body:
  0: plan_id
  1: step_id
  2: verification           # verified, disproved, unknown, not_run
  3: observation_type
  4: observation_digest
  5: observed_at
  6: freshness_until
  7: verifier_version
  8: evidence_id
  9: reason_code_or_null
```

Only `verification = verified` allows the presentation plane to display verified success.

### 7.8 TELEMETRY_UPDATE

```text
schema_id: 130
body:
  0: subscription_id
  1: metric_id
  2: value_type
  3: value
  4: unit
  5: source_id
  6: observed_at
  7: freshness_until
  8: adapter_version
  9: status                # valid, stale, denied, unsupported, error
 10: sample_digest
```

The UI must display `stale`, `denied`, `unsupported`, or `error` instead of interpolating a previous valid value as current.

## 8. Error model

`ERROR` uses schema `900`:

```text
body:
  0: related_request_id
  1: code
  2: retryable
  3: safe_message
  4: details_digest_or_null
  5: retry_after_ms_or_null
```

Error codes:

```text
0x0001 MALFORMED_HEADER
0x0002 BAD_MAGIC
0x0003 UNSUPPORTED_VERSION
0x0004 UNSUPPORTED_CODEC
0x0005 INVALID_FLAGS
0x0006 LENGTH_LIMIT
0x0007 CRC_FAILURE
0x0008 AUTH_FAILURE
0x0009 SESSION_REQUIRED
0x000A SESSION_MISMATCH
0x000B SEQUENCE_REPLAY
0x000C DEADLINE_EXPIRED
0x000D SCHEMA_INVALID
0x000E UNKNOWN_MESSAGE
0x000F UNKNOWN_REQUIRED_FIELD
0x0010 CAPABILITY_UNAVAILABLE
0x0011 PERMISSION_DENIED
0x0012 POLICY_DENIED
0x0013 APPROVAL_REQUIRED
0x0014 APPROVAL_INVALID
0x0015 ACTION_NOT_FOUND
0x0016 ACTION_CANCELLED
0x0017 ACTION_TIMEOUT
0x0018 VERIFICATION_UNKNOWN
0x0019 BACKPRESSURE
0x001A RESOURCE_LIMIT
0x001B SHUTTING_DOWN
0x001C INTERNAL_FAILURE
```

Protocol errors before a valid session cause connection close after a best-effort error frame. Authentication failures are rate-limited and do not reveal whether a session, capability, or identity exists.

## 9. Ordering, correlation, cancellation, and flow control

`sequence` increases by one for every frame sent on a session, including events and errors. A duplicate or lower sequence is rejected. Gaps are tolerated only when the transport reports a recoverable read boundary; otherwise the session is terminated.

`request_id` remains constant across a request and all of its replies/events. `stream_id` separates long-running work. A `CANCEL` frame references the same request and stream, carries the cancellation token, and requires a terminal `ACTION_RESULT` of `cancelled`, `timed_out`, or `unknown`.

The receiver sends `FLOW_CONTROL` when queued work exceeds its window:

```text
schema_id: 140
body:
  0: stream_id
  1: credit_bytes
  2: credit_messages
  3: pause                 # true or false
  4: reason
```

Senders must stop sending application events when credit reaches zero. Control frames, cancellation, and shutdown remain admissible within a reserved control budget.

## 10. Session state machine

```text
DISCONNECTED
  → CONNECTED_UNAUTHENTICATED
  → HELLO_RECEIVED
  → WELCOME_SENT
  → AUTHENTICATED
  → READY
  → ACTIVE
  → DRAINING
  → CLOSED
```

A peer cannot send `INTENT_SUBMIT`, `ACTION_START`, `TELEMETRY_SUBSCRIBE`, or `EVIDENCE_APPEND` before `READY`. The kernel enters `DRAINING` on shutdown, rejects new work, accepts cancellation and evidence flush, then sends `GOODBYE` and closes.

## 11. Security and privacy requirements

The local transport must use OS endpoint permissions or an authenticated loopback identity. Session authentication must use an OS-protected bootstrap secret and HKDF-derived session key. HMAC-SHA-256 authenticates frames after handshake. Use audited cryptographic primitives; do not implement cryptography from scratch.

The codec must:

- reject oversized lengths before allocation;
- reject duplicate map keys and non-canonical payloads;
- bind the session ID, sequence, message type, and payload to the authentication tag;
- reject replayed sequences, expired deadlines, wrong role, and wrong scope;
- redact secrets from error text and evidence records;
- keep remote pairing on a separate authenticated profile;
- never treat model output as an approval receipt;
- fail closed when policy or verification is missing.

## 12. Conformance tests

Every implementation must pass these tests before it can be called MSIPC/1.0 compatible:

1. Encode/decode a known `PING` frame byte-for-byte.
2. Reject bad magic, header length, header words, reserved bits, and CRC.
3. Reject payloads over `MAX_PAYLOAD_BYTES` before allocation.
4. Reject truncated headers, payloads, and authentication trailers.
5. Reject non-canonical maps, duplicate keys, invalid UTF-8, NaN, and excessive nesting.
6. Detect altered header, altered payload, altered session ID, altered sequence, and altered message type through HMAC failure.
7. Reject duplicate and lower sequence values.
8. Reject wrong session, role, capability, plan digest, approval scope, nonce, and expiry.
9. Verify request/reply correlation and stream termination.
10. Verify cancellation produces a terminal non-success result.
11. Verify flow-control pause prevents unbounded event production.
12. Verify deadline expiry is reported as `DEADLINE_EXPIRED` or `timed_out`.
13. Verify stale telemetry is surfaced as stale, not silently reused as current.
14. Verify Mercury cannot invoke the kernel without Serenity’s required policy decision.
15. Verify Serenity cannot claim execution or verification without kernel result/evidence.
16. Verify restart recovery preserves or explicitly marks ledger continuity.
17. Verify fuzzed frames cannot crash the supervisor or allocate unbounded memory.
18. Verify a full intent → plan → policy → approval → action → verify → evidence trace is replayable from retained fixtures.

## 13. First implementation slice

The smallest trustworthy slice is:

```text
HELLO
→ WELCOME
→ READY
→ INTENT_SUBMIT("read system status")
→ PLAN_PROPOSED
→ POLICY_EVALUATE
→ POLICY_DECISION(allow)
→ ACTION_START(system.status)
→ ACTION_RESULT(completed)
→ VERIFY_RESULT(verified)
→ EVIDENCE_APPEND
→ EVIDENCE_ACK
```

The first slice must work through the native diagnostic frontend before WebGL, Flutter, voice, remote pairing, or arbitrary desktop automation is added. This proves that Mercury and Serenity are real protocol participants rather than visual labels.
