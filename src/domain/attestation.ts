export type AttestationStage =
  | 'L0_NOT_RUN'
  | 'L1_POLICY_AUTHORIZED'
  | 'L2_SANDBOX_MUTATED'
  | 'L3_INVARIANTS_PASSED'
  | 'L4_CRYPTO_ATTESTED'
  | 'L5_VERIFIED';

export const ATTESTATION_STAGE_ORDER: AttestationStage[] = [
  'L0_NOT_RUN',
  'L1_POLICY_AUTHORIZED',
  'L2_SANDBOX_MUTATED',
  'L3_INVARIANTS_PASSED',
  'L4_CRYPTO_ATTESTED',
  'L5_VERIFIED',
];

export const STAGE_DESCRIPTIONS: Record<AttestationStage, { label: string; detail: string }> = {
  L0_NOT_RUN: {
    label: 'L0 · Not Run',
    detail: 'Clean baseline state prior to policy verification.',
  },
  L1_POLICY_AUTHORIZED: {
    label: 'L1 · Policy Authorized',
    detail: 'Action verified against zero-trust execution policy rules.',
  },
  L2_SANDBOX_MUTATED: {
    label: 'L2 · Sandbox Mutated',
    detail: 'State mutation executed inside isolated storage adapter.',
  },
  L3_INVARIANTS_PASSED: {
    label: 'L3 · Invariants Passed',
    detail: 'Graph reachability and choice prerequisite invariants passed.',
  },
  L4_CRYPTO_ATTESTED: {
    label: 'L4 · Crypto Attested',
    detail: 'Event canonicalized via RFC 8785 JCS and signed with Ed25519.',
  },
  L5_VERIFIED: {
    label: 'L5 · Verified',
    detail: 'Domain-separated Merkle root computed and ready for OTS anchoring.',
  },
};

export interface StageTransitionResult {
  allowed: boolean;
  nextStage: AttestationStage;
  reason?: string;
}

export function advanceAttestationStage(
  current: AttestationStage,
  target: AttestationStage,
  invariantsPassed: boolean,
): StageTransitionResult {
  const curIdx = ATTESTATION_STAGE_ORDER.indexOf(current);
  const tgtIdx = ATTESTATION_STAGE_ORDER.indexOf(target);

  if (tgtIdx !== curIdx + 1) {
    return {
      allowed: false,
      nextStage: current,
      reason: `Fail-closed guard: cannot transition directly from ${current} to ${target}.`,
    };
  }

  if (target === 'L3_INVARIANTS_PASSED' && !invariantsPassed) {
    return {
      allowed: false,
      nextStage: current,
      reason: 'Invariant gate failed: cannot advance to L3_INVARIANTS_PASSED.',
    };
  }

  return { allowed: true, nextStage: target };
}

export const MAX_JCS_DEPTH = 64;

function compareUtf16CodeUnits(a: string, b: string): number {
  const minLen = Math.min(a.length, b.length);
  for (let i = 0; i < minLen; i++) {
    const diff = a.charCodeAt(i) - b.charCodeAt(i);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
}

/**
 * Parses raw JSON fail-closed, rejecting duplicate object keys at any nesting level
 * as well as trailing tokens or nesting exceeding MAX_JCS_DEPTH.
 */
export function parseJsonStrictNoDuplicates(raw: string): unknown {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('Malformed JSON input: expected non-empty JSON string.');
  }
  let pos = 0;
  const len = raw.length;

  const skipWs = () => {
    while (pos < len) {
      const ch = raw.charCodeAt(pos);
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
        pos++;
      } else {
        break;
      }
    }
  };

  const parseString = (): string => {
    const start = pos;
    if (raw[pos] !== '"') throw new Error(`Expected '"' at offset ${pos}`);
    pos++;
    while (pos < len) {
      const ch = raw[pos];
      if (ch === '\\') {
        pos += 2;
        continue;
      }
      if (ch === '"') {
        pos++;
        return JSON.parse(raw.slice(start, pos)) as string;
      }
      pos++;
    }
    throw new Error('Unterminated JSON string');
  };

  const parseValue = (depth: number): unknown => {
    if (depth > MAX_JCS_DEPTH) {
      throw new Error(`JSON exceeds maximum nesting depth (${MAX_JCS_DEPTH}).`);
    }
    skipWs();
    if (pos >= len) throw new Error('Unexpected end of JSON');
    const ch = raw[pos];
    if (ch === '{') {
      pos++;
      skipWs();
      const out: Record<string, unknown> = {};
      const seenKeys = new Set<string>();
      if (raw[pos] === '}') {
        pos++;
        return out;
      }
      while (pos < len) {
        skipWs();
        const key = parseString();
        if (seenKeys.has(key)) {
          throw new Error(`Duplicate JSON object key rejected (fail-closed): "${key}".`);
        }
        seenKeys.add(key);
        skipWs();
        if (raw[pos] !== ':') throw new Error(`Expected ':' after key "${key}" at offset ${pos}`);
        pos++;
        out[key] = parseValue(depth + 1);
        skipWs();
        if (raw[pos] === '}') {
          pos++;
          return out;
        }
        if (raw[pos] !== ',') throw new Error(`Expected ',' or '}' at offset ${pos}`);
        pos++;
      }
      throw new Error('Unterminated JSON object');
    }
    if (ch === '[') {
      pos++;
      skipWs();
      const arr: unknown[] = [];
      if (raw[pos] === ']') {
        pos++;
        return arr;
      }
      while (pos < len) {
        arr.push(parseValue(depth + 1));
        skipWs();
        if (raw[pos] === ']') {
          pos++;
          return arr;
        }
        if (raw[pos] !== ',') throw new Error(`Expected ',' or ']' at offset ${pos}`);
        pos++;
      }
      throw new Error('Unterminated JSON array');
    }
    if (ch === '"') return parseString();
    if (raw.startsWith('true', pos)) {
      pos += 4;
      return true;
    }
    if (raw.startsWith('false', pos)) {
      pos += 5;
      return false;
    }
    if (raw.startsWith('null', pos)) {
      pos += 4;
      return null;
    }
    const numMatch = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(raw.slice(pos));
    if (numMatch) {
      pos += numMatch[0].length;
      const n = Number(numMatch[0]);
      if (!Number.isFinite(n)) throw new Error('Non-finite JSON number rejected');
      return n;
    }
    throw new Error(`Unexpected token "${ch}" at offset ${pos}`);
  };

  const result = parseValue(0);
  skipWs();
  if (pos !== len) {
    throw new Error(`Trailing data after JSON value at offset ${pos}`);
  }
  return result;
}

/**
 * RFC 8785 JSON Canonicalization Scheme (JCS) deterministic serializer.
 * Sorts object keys strictly by UTF-16 code units with zero whitespace.
 * Rejects non-finite numbers, unsafe symbols/functions, cyclic structures, and depth > MAX_JCS_DEPTH.
 */
export function canonicalizeJson(value: unknown, depth = 0, seen = new WeakSet<object>()): string {
  if (depth > MAX_JCS_DEPTH) {
    throw new Error(`RFC 8785 JCS exceeded max nesting depth (${MAX_JCS_DEPTH}).`);
  }
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Non-finite numbers (NaN/Infinity) are forbidden in RFC 8785 JCS.');
    }
    return Object.is(value, -0) || value === 0 ? '0' : JSON.stringify(value);
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value !== 'object') {
    throw new Error(`Unsupported type "${typeof value}" for RFC 8785 JCS canonicalization.`);
  }
  if (seen.has(value)) {
    throw new Error('Cyclic reference forbidden in RFC 8785 JCS.');
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return (
        '[' +
        value
          .map((item) => (item === undefined ? 'null' : canonicalizeJson(item, depth + 1, seen)))
          .join(',') +
        ']'
      );
    }
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort(compareUtf16CodeUnits);
    const parts = keys.map(
      (k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k], depth + 1, seen)}`,
    );
    return '{' + parts.join(',') + '}';
  } finally {
    seen.delete(value);
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isValidSha256Hex(hex: string): boolean {
  return typeof hex === 'string' && /^[a-f0-9]{64}$/i.test(hex.trim());
}

function hexToBytesStrict(hex: string, expectedByteLength?: number): Uint8Array {
  const clean = hex.trim();
  if (!clean || clean.length % 2 !== 0 || !/^[a-f0-9]+$/i.test(clean)) {
    throw new Error('Invalid hexadecimal digest string.');
  }
  if (expectedByteLength !== undefined && clean.length !== expectedByteLength * 2) {
    throw new Error(`Expected ${expectedByteLength}-byte hex string.`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Domain-separated leaf hash: SHA-256(0x00 || UTF8(canonicalPayload))
 */
export async function hashLeaf(canonicalPayload: string): Promise<string> {
  const payloadBytes = new TextEncoder().encode(canonicalPayload);
  const combined = new Uint8Array(1 + payloadBytes.length);
  combined[0] = 0x00;
  combined.set(payloadBytes, 1);
  return sha256Bytes(combined);
}

/**
 * Domain-separated internal node hash: SHA-256(0x01 || leftBytes || rightBytes)
 */
export async function hashNode(leftHex: string, rightHex: string): Promise<string> {
  const left = hexToBytesStrict(leftHex, 32);
  const right = hexToBytesStrict(rightHex, 32);
  const combined = new Uint8Array(1 + left.length + right.length);
  combined[0] = 0x01;
  combined.set(left, 1);
  combined.set(right, 1 + left.length);
  return sha256Bytes(combined);
}

export interface MerkleTreeResult {
  root: string;
  leafHashes: string[];
  levels: string[][];
}

export async function buildMerkleTree(canonicalPayloads: string[]): Promise<MerkleTreeResult> {
  if (canonicalPayloads.length === 0) {
    const emptyRoot = await hashLeaf('');
    return { root: emptyRoot, leafHashes: [], levels: [[emptyRoot]] };
  }

  const leafHashes = await Promise.all(canonicalPayloads.map((p) => hashLeaf(p)));
  const levels: string[][] = [leafHashes];
  let current = leafHashes;

  while (current.length > 1) {
    const nextLevel: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = i + 1 < current.length ? current[i + 1] : current[i];
      nextLevel.push(await hashNode(left, right));
    }
    levels.push(nextLevel);
    current = nextLevel;
  }

  return {
    root: current[0],
    leafHashes,
    levels,
  };
}

export interface MerkleProofStep {
  position: 'left' | 'right';
  hash: string;
}

export function extractMerkleProof(levels: string[][], leafIndex: number): MerkleProofStep[] {
  if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex >= (levels[0]?.length ?? 0)) {
    throw new Error(`Invalid Merkle leafIndex: ${leafIndex}`);
  }
  const proof: MerkleProofStep[] = [];
  let idx = leafIndex;

  for (let level = 0; level < levels.length - 1; level++) {
    const nodes = levels[level];
    const isRightNode = idx % 2 === 1;
    const siblingIdx = isRightNode ? idx - 1 : idx + 1 < nodes.length ? idx + 1 : idx;
    proof.push({
      position: isRightNode ? 'left' : 'right',
      hash: nodes[siblingIdx],
    });
    idx = Math.floor(idx / 2);
  }

  return proof;
}

export async function verifyMerkleInclusion(
  canonicalPayload: string,
  proof: MerkleProofStep[],
  expectedRoot: string,
): Promise<boolean> {
  try {
    if (!isValidSha256Hex(expectedRoot)) {
      return false;
    }
    let computed = await hashLeaf(canonicalPayload);
    for (const step of proof) {
      if (!step || (step.position !== 'left' && step.position !== 'right') || !isValidSha256Hex(step.hash)) {
        return false;
      }
      computed =
        step.position === 'left'
          ? await hashNode(step.hash, computed)
          : await hashNode(computed, step.hash);
    }
    return computed === expectedRoot.trim().toLowerCase();
  } catch {
    return false;
  }
}

export interface AuditEntry {
  sequence: number;
  eventType: string;
  caseId: string;
  payload: Record<string, unknown>;
  canonicalJcs: string;
  leafHash: string;
  signedMessage?: string;
  signatureHex: string;
  publicKeyHex: string;
  keyId?: string;
  stage: AttestationStage;
  timestampIso: string;
}

export interface KeyRingEntry {
  keyId: string;
  spkiPublicKeyHex: string;
  status: 'active' | 'grace' | 'revoked';
  registeredAtMs: number;
}

/**
 * Supports Ed25519 key rotation and revocation fail-closed checks.
 */
export class AttestationKeyRing {
  private readonly keys = new Map<string, KeyRingEntry>();

  registerKey(keyId: string, spkiPublicKeyHex: string, status: 'active' | 'grace' = 'active', nowMs = Date.now()): void {
    const verifier = new Ed25519AttestationVerifier();
    verifier.extractRaw32BytePublicKey(spkiPublicKeyHex);
    this.keys.set(keyId, {
      keyId,
      spkiPublicKeyHex: spkiPublicKeyHex.trim().toLowerCase(),
      status,
      registeredAtMs: nowMs,
    });
  }

  rotateKey(oldKeyId: string, newKeyId: string, newSpkiPublicKeyHex: string, nowMs = Date.now()): void {
    const existing = this.keys.get(oldKeyId);
    if (existing && existing.status === 'active') {
      existing.status = 'grace';
    }
    this.registerKey(newKeyId, newSpkiPublicKeyHex, 'active', nowMs);
  }

  revokeKey(keyId: string): void {
    const existing = this.keys.get(keyId);
    if (existing) {
      existing.status = 'revoked';
    }
  }

  getKey(keyId: string): KeyRingEntry | undefined {
    return this.keys.get(keyId);
  }
}

/**
 * Bounded replay-protection nonce store with configurable clock-skew enforcement.
 */
export class AttestationReplayGuard {
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly maxSkewMs = 300_000,
    private readonly maxEntries = 4096,
  ) {}

  consume(nonce: string, timestampMs: number, nowMs = Date.now()): { ok: boolean; reason?: string } {
    const cleanNonce = typeof nonce === 'string' ? nonce.trim() : '';
    if (!cleanNonce || cleanNonce.length < 4 || cleanNonce.length > 128) {
      return { ok: false, reason: 'Invalid or missing attestation nonce.' };
    }
    if (!Number.isFinite(timestampMs) || Math.abs(nowMs - timestampMs) > this.maxSkewMs) {
      return { ok: false, reason: 'Attestation timestamp outside acceptable clock-skew window.' };
    }
    for (const [k, seenAt] of this.seen.entries()) {
      if (nowMs - seenAt > this.maxSkewMs) {
        this.seen.delete(k);
      }
    }
    if (this.seen.has(cleanNonce)) {
      return { ok: false, reason: `Replay detected for nonce "${cleanNonce}".` };
    }
    if (this.seen.size >= this.maxEntries) {
      const oldest = this.seen.keys().next().value;
      if (oldest) this.seen.delete(oldest);
    }
    this.seen.set(cleanNonce, nowMs);
    return { ok: true };
  }
}

const ED25519_SPKI_DER_PREFIX_HEX = '302a300506032b6570032100';

/**
 * Offline Ed25519 signature verifier compatible with Node crypto SPKI DER exports,
 * Python SubjectPublicKeyInfo DER exports, and raw 32-byte Ed25519 public keys.
 * Supports both direct payloadHash signing and challenge-bound `${payloadHash}:${nonce}:${timestampMs}` messages.
 */
export class Ed25519AttestationVerifier {
  extractRaw32BytePublicKey(hexKey: string): Uint8Array {
    const normalized = hexKey.trim().toLowerCase();
    if (!/^[a-f0-9]+$/.test(normalized)) {
      throw new Error('Ed25519 public key must be valid hexadecimal.');
    }
    if (normalized.length === 88 && normalized.startsWith(ED25519_SPKI_DER_PREFIX_HEX)) {
      return hexToBytesStrict(normalized.slice(ED25519_SPKI_DER_PREFIX_HEX.length), 32);
    }
    if (normalized.length === 64) {
      return hexToBytesStrict(normalized, 32);
    }
    throw new Error('Invalid Ed25519 public key length or SPKI DER header.');
  }

  toSpkiDerBytes(hexKey: string): Uint8Array {
    const raw32 = this.extractRaw32BytePublicKey(hexKey);
    const prefix = hexToBytesStrict(ED25519_SPKI_DER_PREFIX_HEX);
    const out = new Uint8Array(prefix.length + raw32.length);
    out.set(prefix, 0);
    out.set(raw32, prefix.length);
    return out;
  }

  async verifyAttestation(params: {
    payloadHashHex: string;
    signedMessage?: string;
    signatureHex: string;
    spkiPublicKeyHex: string;
    keyId?: string;
    keyRing?: AttestationKeyRing;
    replayGuard?: AttestationReplayGuard;
    nowMs?: number;
  }): Promise<boolean> {
    try {
      const cleanHash = params.payloadHashHex.trim();
      if (!/^[a-fA-F0-9]{64}$/.test(cleanHash)) {
        return false;
      }

      if (params.keyRing && params.keyId) {
        const entry = params.keyRing.getKey(params.keyId);
        if (!entry || entry.status === 'revoked') {
          return false;
        }
        if (entry.spkiPublicKeyHex !== params.spkiPublicKeyHex.trim().toLowerCase()) {
          return false;
        }
      }

      const cleanMessage = params.signedMessage ? params.signedMessage.trim() : cleanHash;
      if (cleanMessage !== cleanHash) {
        const parts = cleanMessage.split(':');
        if (parts.length !== 3 || parts[0].toLowerCase() !== cleanHash.toLowerCase()) {
          return false;
        }
        if (params.replayGuard) {
          const ts = Number(parts[2]);
          const replay = params.replayGuard.consume(parts[1], ts, params.nowMs ?? Date.now());
          if (!replay.ok) {
            return false;
          }
        }
      } else if (params.replayGuard) {
        // Challenge-bound nonce required when replayGuard is enforced
        return false;
      }

      const cleanSig = params.signatureHex.trim().toLowerCase();
      if (!/^[a-f0-9]{128}$/.test(cleanSig)) {
        return false;
      }

      const spkiBytes = this.toSpkiDerBytes(params.spkiPublicKeyHex);
      const sigBytes = hexToBytesStrict(cleanSig, 64);
      if (spkiBytes.length !== 44 || sigBytes.length !== 64) {
        return false;
      }

      const spkiBuffer = new Uint8Array(spkiBytes).buffer;
      const sigBuffer = new Uint8Array(sigBytes).buffer;
      const messageBytes = new TextEncoder().encode(cleanMessage);
      const msgBuffer = new Uint8Array(messageBytes).buffer;

      const key = await globalThis.crypto.subtle.importKey(
        'spki',
        spkiBuffer,
        { name: 'Ed25519' },
        false,
        ['verify'],
      );

      return await globalThis.crypto.subtle.verify(
        { name: 'Ed25519' },
        key,
        sigBuffer,
        msgBuffer,
      );
    } catch {
      return false;
    }
  }
}

export const defaultEd25519Verifier = new Ed25519AttestationVerifier();
