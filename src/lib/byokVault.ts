export type BrainBackendType = 'frontier' | 'uncensored_api' | 'local_archive';

export interface ChatModelEndpoint {
  id: string;
  label: string;
  backend: BrainBackendType;
  modelId: string;
  endpointUrl?: string;
}

export const DEFAULT_BRAIN_ENDPOINTS: ChatModelEndpoint[] = [
  { id: 'gemini-hydrogen', label: 'Gemini 4 Hydrogen (Frontier)', backend: 'frontier', modelId: 'gemini-4-hydrogen' },
  { id: 'gemini-carbon', label: 'Gemini 4 Carbon (Deep Reason)', backend: 'frontier', modelId: 'gemini-4-carbon' },
  { id: 'gemini-neon', label: 'Gemini 4 Neon (Multimodal)', backend: 'frontier', modelId: 'gemini-4-neon' },
  { id: 'gemini-flash-lite', label: 'Gemini 3.1 Flash Lite (Fast)', backend: 'frontier', modelId: 'gemini-3.1-flash-lite' },
  { id: 'open-uncensored', label: 'Uncensored API Route', backend: 'uncensored_api', modelId: 'dolphin-2.9-70b' },
  { id: 'local-archive', label: 'Local Offline Archive', backend: 'local_archive', modelId: 'local-gguf-q4' },
];

const BYOK_GEMINI_KEY = 'mercurysi_byok_gemini_v1';
const BYOK_OPEN_KEY = 'mercurysi_byok_open_v1';
const ACTIVE_BRAIN_KEY = 'mercurysi_active_brain_v1';

const MIN_BYOK_KEY_LENGTH = 12;
const MAX_BYOK_KEY_LENGTH = 512;

export interface ByokKeyValidation {
  valid: boolean;
  reason?: string;
}

export interface VaultStorageStatus {
  available: boolean;
  lastError: string | null;
}

let interceptorInstalled = false;
let lastVaultStorageStatus: VaultStorageStatus = { available: true, lastError: null };

export function validateByokKeyFormat(rawKey: string): ByokKeyValidation {
  if (typeof rawKey !== 'string') {
    return { valid: false, reason: 'API key must be a string.' };
  }
  const trimmed = rawKey.trim();
  if (!trimmed) {
    return { valid: false, reason: 'API key must not be empty.' };
  }
  if (/[\r\n\0\s]/.test(trimmed)) {
    return { valid: false, reason: 'API key must not contain whitespace or control characters.' };
  }
  // Reject non-printable ASCII control chars
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return { valid: false, reason: 'API key contains disallowed control characters.' };
  }
  if (trimmed.length < MIN_BYOK_KEY_LENGTH) {
    return {
      valid: false,
      reason: `API key appears truncated (minimum ${MIN_BYOK_KEY_LENGTH} characters).`,
    };
  }
  if (trimmed.length > MAX_BYOK_KEY_LENGTH) {
    return {
      valid: false,
      reason: `API key exceeds maximum allowed length (${MAX_BYOK_KEY_LENGTH} characters).`,
    };
  }
  return { valid: true };
}

export function scrubSecrets(input: string, extraSecrets: string[] = []): string {
  if (!input) return input;
  let scrubbed = input;

  // Dynamic active session keys + explicit caller secrets
  const { geminiKey, openKey } = getByokKeys();
  for (const secret of [geminiKey, openKey, ...extraSecrets]) {
    if (secret && secret.length >= 6) {
      scrubbed = scrubbed.split(secret).join('[REDACTED_KEY]');
    }
  }

  // Known credential patterns (Gemini AIza..., OpenAI/OpenRouter sk-..., Bearer tokens, query params)
  scrubbed = scrubbed
    .replace(/AIza[A-Za-z0-9_-]{8,}/g, '[REDACTED_GEMINI_KEY]')
    .replace(/\bsk-(?:or-)?[A-Za-z0-9_-]{8,}/g, '[REDACTED_API_KEY]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, '$1[REDACTED_TOKEN]')
    .replace(/([?&](?:key|api_key|token|access_token|secret)=)[^&\s#]+/gi, '$1[REDACTED]');

  return scrubbed;
}

export function getVaultStorageStatus(): VaultStorageStatus {
  return { ...lastVaultStorageStatus };
}

export function getByokKeys(): { geminiKey: string; openKey: string } {
  try {
    if (typeof sessionStorage === 'undefined') {
      return { geminiKey: '', openKey: '' };
    }
    const rawGemini = sessionStorage.getItem(BYOK_GEMINI_KEY) || '';
    const rawOpen = sessionStorage.getItem(BYOK_OPEN_KEY) || '';
    lastVaultStorageStatus = { available: true, lastError: null };
    return {
      geminiKey: rawGemini && validateByokKeyFormat(rawGemini).valid ? rawGemini : '',
      openKey: rawOpen && validateByokKeyFormat(rawOpen).valid ? rawOpen : '',
    };
  } catch (err) {
    lastVaultStorageStatus = {
      available: false,
      lastError: err instanceof Error ? err.message : 'sessionStorage read failed',
    };
    return { geminiKey: '', openKey: '' };
  }
}

export function setByokKeys(geminiKey: string, openKey = ''): void {
  const cleanGemini = geminiKey.trim();
  const cleanOpen = openKey.trim();

  if (cleanGemini) {
    const check = validateByokKeyFormat(cleanGemini);
    if (!check.valid) {
      throw new Error(`Invalid Gemini BYOK key: ${check.reason}`);
    }
  }
  if (cleanOpen) {
    const check = validateByokKeyFormat(cleanOpen);
    if (!check.valid) {
      throw new Error(`Invalid Open/Uncensored BYOK key: ${check.reason}`);
    }
  }

  if (typeof sessionStorage === 'undefined') {
    lastVaultStorageStatus = { available: false, lastError: 'sessionStorage is unavailable' };
    return;
  }

  try {
    if (cleanGemini) sessionStorage.setItem(BYOK_GEMINI_KEY, cleanGemini);
    else sessionStorage.removeItem(BYOK_GEMINI_KEY);

    if (cleanOpen) sessionStorage.setItem(BYOK_OPEN_KEY, cleanOpen);
    else sessionStorage.removeItem(BYOK_OPEN_KEY);

    lastVaultStorageStatus = { available: true, lastError: null };
  } catch (err) {
    lastVaultStorageStatus = {
      available: false,
      lastError: err instanceof Error ? err.message : 'sessionStorage write failed',
    };
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('mercurysi-vault-updated'));
    window.dispatchEvent(new Event('byok-updated'));
  }
}

export function getByokKey(): string {
  return getByokKeys().geminiKey;
}

export function setByokKey(rawKey: string): void {
  const { openKey } = getByokKeys();
  setByokKeys(rawKey, openKey);
}

export function getActiveBrain(): ChatModelEndpoint {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(ACTIVE_BRAIN_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatModelEndpoint;
        if (parsed?.id && parsed?.modelId && parsed?.backend) {
          return parsed;
        }
      }
    }
  } catch {
    // Fallback to default endpoint
  }
  return DEFAULT_BRAIN_ENDPOINTS[0];
}

export function setActiveBrain(endpoint: ChatModelEndpoint): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(ACTIVE_BRAIN_KEY, JSON.stringify(endpoint));
    lastVaultStorageStatus = { available: true, lastError: null };
  } catch (err) {
    lastVaultStorageStatus = {
      available: false,
      lastError: err instanceof Error ? err.message : 'sessionStorage write failed',
    };
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('mercurysi-vault-updated'));
    window.dispatchEvent(new Event('byok-updated'));
  }
}

export function withByokHeaders(headers?: HeadersInit): Headers {
  const merged = new Headers(headers);
  const { geminiKey, openKey } = getByokKeys();
  const brain = getActiveBrain();

  if (geminiKey && validateByokKeyFormat(geminiKey).valid && !merged.has('x-byok-gemini-key')) {
    merged.set('x-byok-gemini-key', geminiKey);
  }
  if (openKey && validateByokKeyFormat(openKey).valid && !merged.has('x-byok-open-key')) {
    merged.set('x-byok-open-key', openKey);
  }
  if (!merged.has('x-mercurysi-brain')) {
    merged.set('x-mercurysi-brain', brain.id);
  }
  return merged;
}

function isSameOriginApiEndpoint(input: RequestInfo | URL): boolean {
  try {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost';
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const resolved = new URL(rawUrl, origin);
    return (
      resolved.origin === origin &&
      (resolved.pathname.startsWith('/api/gemini/') ||
        resolved.pathname.startsWith('/api/mercurysi/'))
    );
  } catch {
    return false;
  }
}

export function installByokFetchInterceptor(): void {
  if (typeof window === 'undefined' || interceptorInstalled) return;
  interceptorInstalled = true;

  const originalFetch = window.fetch.bind(window);
  const patchedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (isSameOriginApiEndpoint(input)) {
      const headers = withByokHeaders(
        init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined),
      );
      return originalFetch(input, { ...init, headers });
    }

    return originalFetch(input, init);
  };

  try {
    window.fetch = patchedFetch;
  } catch {
    try {
      Object.defineProperty(window, 'fetch', {
        value: patchedFetch,
        writable: true,
        configurable: true,
      });
    } catch {
      // Ignore if window.fetch cannot be reassigned in current environment
    }
  }
}
