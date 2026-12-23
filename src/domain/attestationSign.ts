import {
  defaultEd25519Verifier,
  type AttestationStage,
  type Ed25519AttestationVerifier,
} from './attestation';

export interface AttestationSignRequest {
  payloadHash: string;
  nonce: string;
  timestampMs: number;
}

export interface VerifiedSignResponse {
  signatureHex: string;
  publicKeyHex: string;
  signedMessage: string;
}

const SIGNATURE_HEX = /^[a-f0-9]{128}$/;

/** New audit entries reach L4 only with a verified signature; offline fallback stays at L2. */
export function auditStageForAttestation(attested: boolean): AttestationStage {
  return attested ? 'L4_CRYPTO_ATTESTED' : 'L2_SANDBOX_MUTATED';
}

/** Challenge message the server signs for this request (see /api/attestation/sign). */
export function expectedSigningMessage(request: AttestationSignRequest): string {
  const cleanNonce = request.nonce.trim().slice(0, 128).replace(/:/g, '_');
  return cleanNonce
    ? `${request.payloadHash}:${cleanNonce}:${request.timestampMs}`
    : request.payloadHash;
}

/**
 * Validate a /api/attestation/sign response fail-closed: check the field formats,
 * require the signed message to bind this payload hash, nonce, and timestamp, and
 * verify the Ed25519 signature with the returned public key.
 */
export async function validateSignResponse(
  data: unknown,
  request: AttestationSignRequest,
  verifier: Ed25519AttestationVerifier = defaultEd25519Verifier,
): Promise<VerifiedSignResponse | null> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  if (record.algorithm !== 'Ed25519') return null;

  const signatureHex = typeof record.signatureHex === 'string' ? record.signatureHex.trim().toLowerCase() : '';
  const publicKeyHex = typeof record.publicKeyHex === 'string' ? record.publicKeyHex.trim().toLowerCase() : '';
  const signedMessage = typeof record.signedMessage === 'string' ? record.signedMessage : '';

  if (!SIGNATURE_HEX.test(signatureHex)) return null;
  try {
    verifier.extractRaw32BytePublicKey(publicKeyHex);
  } catch {
    return null;
  }
  if (signedMessage !== expectedSigningMessage(request)) return null;

  const valid = await verifier.verifyAttestation({
    payloadHashHex: request.payloadHash,
    signedMessage,
    signatureHex,
    spkiPublicKeyHex: publicKeyHex,
  });
  if (!valid) return null;

  return { signatureHex, publicKeyHex, signedMessage };
}

/** Request a server signature and return it only when validation passes. */
export async function requestAttestationSignature(
  request: AttestationSignRequest,
  options: { fetchImpl?: typeof fetch; verifier?: Ed25519AttestationVerifier } = {},
): Promise<VerifiedSignResponse | null> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl('/api/attestation/sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    return await validateSignResponse(data, request, options.verifier);
  } catch {
    return null;
  }
}
