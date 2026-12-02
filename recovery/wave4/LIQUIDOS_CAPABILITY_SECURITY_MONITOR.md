# LiquidOS Capability Security Monitor

## Purpose

The capability security monitor is the mandatory policy boundary between an authenticated IPC session and a LiquidOS capability adapter. It enforces identity, route ACLs, fine-grained operation permissions, scope, expiry, replay protection, risk policy, resource limits, and audit evidence.

The monitor is not a UI feature and is not satisfied by a role string in a HELLO message. Mercury, Serenity, the HUD, remote devices, and plugins are all untrusted callers until their transport identity, session, capability token, and policy context are verified.

## Authority model

```text
Transport identity
        │
        ▼
Session authenticator
        │ authenticated principal + session
        ▼
Route ACL evaluator
        │ may this principal address this message route?
        ▼
Capability verifier
        │ may this token perform this operation on this resource?
        ▼
Serenity policy evaluator
        │ is the operation allowed under current risk/privacy state?
        ▼
Resource and rate limiter
        │ is it within quotas, deadlines, and concurrency limits?
        ▼
Capability adapter
        │ performs the operation
        ▼
Verifier + evidence ledger
```

Mercury is the planner and execution coordinator. Serenity is the policy and assurance authority. The security monitor is the kernel-enforced mechanism that makes those roles real. Mercury cannot bypass Serenity, and Serenity cannot claim execution without a kernel result and verifier evidence.

## Security objects

### Principal

A principal identifies the authenticated caller, not merely the requested persona.

```text
Principal {
  principal_id: 32-byte stable identifier
  role: Client | Mercury | Serenity | Kernel | Supervisor | Plugin | RemoteDevice
  process_identity: OS-bound identity or attestation reference
  installation_id: 16-byte instance identifier
  trust_level: LocalAuthenticated | RemoteAuthenticated | Untrusted
  session_id: 16-byte MSIPC session
  issuer: identity authority
}
```

A session is bound to exactly one principal. Reusing a session ID with a different process identity, role, or installation is a security failure.

### Resource

A resource is canonicalized before ACL matching. It has a type, stable identifier, and optional hierarchy.

```text
Resource {
  resource_type: telemetry | file | process | window | browser | audio | notification | model | device | ledger | route
  resource_id: canonical identifier
  parent: optional resource identifier
  labels: bounded key/value attributes
}
```

Examples:

```text
telemetry:cpu
telemetry:gpu.temperature
process:spotify
file:/home/user/Documents/report.pdf
route:action.start
ledger:evidence.append
```

Canonicalization must reject path traversal, ambiguous Unicode normalization, NUL bytes, unbounded labels, mixed separators, and implicit wildcard expansion.

### Operation

Operations are explicit verbs, not arbitrary strings:

```text
read
observe
subscribe
plan
approve
execute
cancel
verify
append
configure
pair
administer
```

An operation is always evaluated with a resource, input constraints, risk class, and requested effect.

### Capability token

A capability token is a scoped, time-limited authorization object. It is not a general session credential.

```text
CapabilityToken {
  token_id: 16-byte unique identifier
  subject: principal_id
  issuer: security-monitor or Serenity policy authority
  session_id: 16-byte bound session
  resource_type
  resource_scope
  operations: bitset
  risk_ceiling
  input_constraints
  issued_at
  expires_at
  max_uses
  nonce
  parent_token_id: optional
  epoch
  authenticator: HMAC or signature
}
```

A token is valid only when all of the following hold:

- the token authenticator verifies;
- the subject matches the authenticated principal;
- the session matches the current IPC session;
- the token epoch is current or explicitly grace-valid;
- the operation is included;
- the resource is inside the token scope;
- the risk is at or below the token ceiling;
- the time is within `issued_at..expires_at`;
- the nonce and token ID have not been replayed;
- use count and quota have not been exhausted;
- Serenity policy does not deny or require an additional approval.

Tokens must not contain executable code or unvalidated model output.

## ACL model

ACLs control route and resource reachability. Capabilities control the final operation. Both must pass.

```text
AclRule {
  rule_id
  priority
  effect: Allow | Deny
  principal_selector
  role_selector
  route_selector
  resource_selector
  operation_set
  risk_ceiling
  conditions
  quota_profile
  expires_at
  policy_version
}
```

### Evaluation order

1. Reject malformed or non-canonical resource and route IDs.
2. Resolve the authenticated principal from the session.
3. Evaluate explicit deny rules for the exact principal and resource.
4. Evaluate explicit deny rules for the role, route, and resource class.
5. Evaluate the most-specific allow rules.
6. Intersect the ACL result with the presented capability token.
7. Apply Serenity’s risk, privacy, freshness, and approval decision.
8. Apply quotas, deadline, concurrency, and rate limits.
9. Emit a signed or hash-linked decision record.
10. Route only if the final result is `Allow` or `AllowWithApproval` with a valid receipt.

The default is deny. A broad allow cannot override a more-specific deny. Deny precedence must be deterministic and documented; policy evaluation must not depend on map iteration order.

### Selectors

Selectors are exact by default. Wildcards are restricted to predeclared namespaces:

```text
route:telemetry.read
route:action.start
resource:telemetry.*
resource:file:/home/user/Documents/*
```

No wildcard may cross a resource type or filesystem root. A rule that expands beyond its declared namespace is invalid at load time.

### Example policy

```text
allow  principal=mercury
       route=plan.propose
       resource=command:local
       operations=plan,observe
       risk<=read_only

allow  principal=mercury
       route=action.start
       resource=process:allowlisted
       operations=execute,cancel
       risk<=reversible
       condition=serenity_receipt_present

allow  principal=serenity
       route=policy.evaluate
       resource=policy:local
       operations=read,approve,deny
       risk<=sensitive

allow  principal=client
       route=approval.grant
       resource=plan:presented
       operations=approve
       condition=user_present

allow  principal=kernel
       route=evidence.append
       resource=ledger:local
       operations=append

 deny  principal=remote_device
       route=action.start
       resource=credential:*
       operations=execute
```

## IPC routing pipeline

Every inbound MSIPC frame passes through this sequence before dispatch:

```text
read bounded frame
  → verify header, CRC, session, sequence, authentication tag
  → decode canonical payload
  → resolve message route and required operation
  → resolve authenticated Principal
  → validate capability envelope
  → ACL evaluation
  → Serenity policy decision
  → approval receipt validation if required
  → quota/deadline/cancellation admission
  → dispatch to typed adapter
  → verify effect
  → append evidence
  → send redacted result
```

The router must never dispatch first and ask the monitor afterward. The adapter receives an `AuthorizedRequest`, not the raw IPC frame.

```text
AuthorizedRequest {
  request_id
  principal
  session_id
  route
  resource
  operation
  sanitized_input
  capability_id
  policy_decision_id
  approval_id: optional
  deadline
  cancellation_token
  evidence_context
}
```

Raw model text, raw user text, and UI role labels are never passed to an adapter as authority.

## Mercury and Serenity rules

### Mercury

Mercury may:

- submit and normalize intent;
- propose plans;
- request capability descriptors;
- request read-only telemetry;
- request execution for allowlisted operations when ACL, capability, Serenity decision, and approval requirements pass;
- cancel its own authorized work.

Mercury may not:

- issue or widen a capability token;
- approve its own risky action;
- append verified evidence directly;
- bypass the kernel;
- convert an adapter return into verified success without the verifier.

### Serenity

Serenity may:

- inspect plans, capabilities, freshness, and evidence requirements;
- allow, narrow, deny, or require approval;
- issue policy decisions and bounded approval requirements;
- request verification and recovery;
- inspect audit records.

Serenity may not:

- silently invoke a privileged adapter through an unlogged path;
- grant a scope wider than the authenticated user or system policy permits;
- erase or rewrite evidence;
- treat missing evidence as verified success.

### User/client

The user-facing client may approve or reject a displayed plan. An approval receipt is bound to the exact plan digest, step scope, session, risk class, and expiry. Approval cannot be transferred from the local client to a remote device unless a separate remote approval policy explicitly authorizes it.

## Revocation and lifecycle

Revocation must work at several levels:

- **Token revocation:** add token ID to a bounded revocation index.
- **Epoch rotation:** invalidate all tokens from an old capability epoch.
- **Session revocation:** close the session and reject its frames.
- **Principal revocation:** invalidate future sessions and active sessions.
- **Policy revocation:** increment policy version and require re-evaluation.
- **Adapter revocation:** mark the capability unavailable or blocked.
- **Pairing revocation:** invalidate remote identity and keys.

Revocation is fail-closed. If the revocation index is unavailable, sensitive and destructive operations are blocked rather than optimistically allowed.

## Quotas and fine-grained limits

Each allowed route receives a quota profile:

```text
QuotaProfile {
  max_concurrent
  max_requests_per_window
  max_bytes_in
  max_bytes_out
  max_execution_ms
  max_network_bytes
  max_file_bytes
  max_token_uses
}
```

Quotas are keyed by principal, session, capability, route, and resource class. A telemetry subscription may have a high read count but no execute permission. A file-read capability may be limited to one directory, one file-size ceiling, and one expiry window.

## Audit and evidence

Each decision emits an `AccessDecisionRecord`:

```text
AccessDecisionRecord {
  decision_id
  previous_hash
  request_id
  session_id
  principal_id
  role
  route
  resource
  operation
  acl_rule_ids
  capability_id
  policy_decision_id
  approval_id
  quota_result
  decision: allow | deny | unknown | blocked
  reason_codes
  policy_version
  token_epoch
  observed_at
  input_digest
  output_digest: optional
}
```

The UI may display a human-readable explanation, but the ledger stores the structured decision. Secrets, raw credentials, and unnecessary user input are redacted before persistence.

The minimum denial reasons are:

```text
UNAUTHENTICATED
SESSION_MISMATCH
ROLE_NOT_ALLOWED
ROUTE_DENIED
RESOURCE_OUT_OF_SCOPE
OPERATION_NOT_GRANTED
TOKEN_INVALID
TOKEN_EXPIRED
TOKEN_REPLAY
TOKEN_REVOKED
EPOCH_STALE
RISK_EXCEEDED
APPROVAL_REQUIRED
APPROVAL_INVALID
QUOTA_EXCEEDED
DEADLINE_EXPIRED
CAPABILITY_UNAVAILABLE
EVIDENCE_MISSING
POLICY_UNKNOWN
```

## Fail-closed behavior

The monitor returns `UNKNOWN` or `BLOCKED`, never `ALLOW`, when:

- ACLs cannot be loaded or their version is ambiguous;
- policy and capability versions do not match;
- token verification is unavailable;
- the clock or deadline source is invalid;
- revocation state cannot be consulted for sensitive actions;
- the required Serenity decision is missing;
- required evidence is stale or absent;
- the route is not in the registry;
- the adapter reports unsupported or permission denied;
- the request exceeds a bounded parser or resource limit.

A visual “success” state is prohibited unless the underlying decision, action, and verification records exist.

## Integration with the existing IPC ring

The ring buffer remains a transport primitive. It must not perform policy decisions itself. The producer and consumer capabilities authorize channel direction and channel use; the security monitor authorizes the semantic message carried inside the slot.

Recommended flow:

```text
ring consumer capability check
  → FrameCodec::borrow
  → session/authentication check
  → CBOR schema decode
  → SecurityMonitor::authorize
  → AuthorizedRequest
  → adapter dispatch
```

A ring token such as `RIGHT_PRODUCE` or `RIGHT_CONSUME` does not imply `action.start`, `file.read`, or `evidence.append`. Transport access and semantic access remain separate capabilities.

## Reference API

```rust
pub trait SecurityMonitor {
    fn authenticate_session(&self, hello: &Hello<'_>) -> Result<Session, SecurityError>;
    fn authorize(&self, request: AccessRequest<'_>) -> Decision;
    fn issue_capability(&self, grant: CapabilityGrant) -> Result<CapabilityToken, SecurityError>;
    fn revoke_token(&self, token_id: TokenId) -> Result<(), SecurityError>;
    fn rotate_epoch(&self, scope: CapabilityScope) -> Result<Epoch, SecurityError>;
    fn append_decision(&self, decision: &Decision) -> Result<EvidenceId, SecurityError>;
}

pub struct AccessRequest<'a> {
    pub principal: &'a Principal,
    pub session: &'a Session,
    pub route: RouteId,
    pub resource: Resource,
    pub operation: Operation,
    pub token: &'a CapabilityToken,
    pub policy_context: PolicyContext,
    pub input_digest: Digest,
    pub deadline: Deadline,
}

pub enum Decision {
    Allow(AuthorizedRequest),
    AllowWithApproval(ApprovalChallenge),
    Deny { reasons: Vec<ReasonCode>, evidence: EvidenceId },
    Unknown { reasons: Vec<ReasonCode>, evidence: EvidenceId },
    Blocked { reasons: Vec<ReasonCode>, evidence: EvidenceId },
}
```

The production implementation must make the ACL store immutable during a decision evaluation. Policy updates create a new version, and in-flight requests retain the version that authorized them.

## Acceptance tests

The monitor is ready for the next integration gate only when these cases are deterministic and evidenced:

1. Unauthenticated frame is rejected before route lookup.
2. Authenticated Mercury may propose but cannot execute without policy.
3. Serenity can deny a Mercury plan and the adapter is never called.
4. A valid read-only token cannot execute a reversible operation.
5. A token scoped to `process:spotify` cannot act on `process:terminal`.
6. A token for one session cannot be replayed in another session.
7. Expired, revoked, wrong-epoch, wrong-nonce, and wrong-subject tokens fail.
8. A specific deny rule overrides a broad allow rule.
9. ACL evaluation is independent of rule insertion/map iteration order.
10. Missing revocation state blocks sensitive and destructive operations.
11. Approval is bound to the exact plan digest and step scope.
12. Cancelled and timed-out actions cannot produce verified success.
13. Quotas stop the request before adapter dispatch.
14. Ring transport rights do not grant semantic operation rights.
15. Every allow, deny, unknown, and blocked decision produces a hash-linked audit record.
16. Malformed, oversized, non-canonical, and fuzzed requests fail without unbounded allocation.
17. Policy rotation invalidates or re-evaluates the correct in-flight requests.
18. Restart recovery preserves the revocation epoch and evidence continuity.

## Current status

This document is an architecture and enforcement contract. It is not evidence that the monitor is implemented. The existing Rust crate has local verification for the IPC framing, CBOR subset, handshake, capability ring, and notification primitives. The ACL store, route evaluator, capability issuance/revocation service, Serenity policy integration, adapter authorization boundary, and evidence decision ledger remain the next implementation workstream.
