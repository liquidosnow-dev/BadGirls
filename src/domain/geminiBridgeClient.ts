import { type BrainBackendType, scrubSecrets, withByokHeaders } from '../lib/byokVault';
import type { TrustedGenUIWidget } from './genUiCatalog';

export interface ChatTurnInput {
  role: 'user' | 'model';
  text: string;
}

export interface ChatResponsePayload {
  text: string;
  model: string;
  backend?: BrainBackendType;
  elapsedMs: number;
  fallbackUsed?: boolean;
  fallbackReason?: string;
}

export interface MercurysiTeardownCard {
  targetSummary: string;
  detectedEngines: string[];
  securityFindings: string[];
  recommendedActions: string[];
}

export interface TeardownResponsePayload {
  card: MercurysiTeardownCard;
  model: string;
  elapsedMs: number;
}

export interface ReasonAuditResponsePayload {
  text: string;
  model: string;
  thinkingLevel: string;
  elapsedMs: number;
}

export interface GenUiCardResponsePayload {
  widget: TrustedGenUIWidget;
  model: string;
  elapsedMs: number;
}

export interface TranscribeResponsePayload {
  transcript: string;
  model: string;
  elapsedMs: number;
}

export interface VisionAnalysisResponsePayload {
  analysis: string;
  model: string;
  elapsedMs: number;
}

export interface ImageGenResponsePayload {
  imageUrl: string;
  caption: string;
  model: string;
  aspectRatio: string;
  elapsedMs: number;
}

export interface VideoGenResponsePayload {
  videoUrl: string;
  model: string;
  aspectRatio: string;
  elapsedMs: number;
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerSnapshot {
  state: CircuitState;
  consecutiveFailures: number;
  openedAt: number | null;
}

export class CircuitBreaker {
  private state: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private openedAt: number | null = null;

  constructor(
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 15_000,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  allowRequest(): boolean {
    if (this.state === 'closed') return true;
    if (this.state === 'open') {
      const elapsed = this.nowFn() - (this.openedAt ?? 0);
      if (elapsed >= this.cooldownMs) {
        this.state = 'half_open';
        return true;
      }
      return false;
    }
    return true;
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.openedAt = null;
    this.state = 'closed';
  }

  recordFailure(): void {
    this.consecutiveFailures += 1;
    if (this.state === 'half_open' || this.consecutiveFailures >= this.failureThreshold) {
      this.state = 'open';
      this.openedAt = this.nowFn();
    }
  }

  reset(): void {
    this.state = 'closed';
    this.consecutiveFailures = 0;
    this.openedAt = null;
  }

  snapshot(): CircuitBreakerSnapshot {
    return {
      state: this.state,
      consecutiveFailures: this.consecutiveFailures,
      openedAt: this.openedAt,
    };
  }
}

export class GeminiBridgeError extends Error {
  public readonly status: number;
  public readonly hint?: string;
  public readonly retryable: boolean;

  constructor(message: string, status: number, hint?: string, retryable = false) {
    const safeMsg = scrubSecrets(message);
    const safeHint = hint ? scrubSecrets(hint) : undefined;
    super(safeHint ? `${safeMsg} (${safeHint})` : safeMsg);
    this.name = 'GeminiBridgeError';
    this.status = status;
    this.hint = safeHint;
    this.retryable = retryable;
  }
}

export interface GeminiBridgeRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface GeminiBridgeClientOptions {
  fetchFn?: FetchLike;
  baseUrl?: string;
  defaultTimeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  circuitBreaker?: CircuitBreaker;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new GeminiBridgeError('Request aborted before retry.', 499, 'Aborted', false));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new GeminiBridgeError('Request aborted during backoff.', 499, 'Aborted', false));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class GeminiBridgeClient {
  private readonly fetchFn: FetchLike;
  private readonly baseUrl: string;
  private readonly defaultTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  public readonly circuitBreaker: CircuitBreaker;

  constructor(options?: GeminiBridgeClientOptions) {
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
    this.baseUrl = (options?.baseUrl ?? '').replace(/\/+$/, '');
    this.defaultTimeoutMs = options?.defaultTimeoutMs ?? 30_000;
    this.maxRetries = Math.max(0, Math.min(options?.maxRetries ?? 1, 4));
    this.retryDelayMs = Math.max(0, options?.retryDelayMs ?? 120);
    this.circuitBreaker = options?.circuitBreaker ?? new CircuitBreaker(3, 15_000);
  }

  private async postJson<T>(
    path: string,
    payload: Record<string, unknown>,
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<T> {
    if (!this.circuitBreaker.allowRequest()) {
      throw new GeminiBridgeError(
        'Circuit breaker is open after repeated upstream failures.',
        503,
        'Wait for cooldown or use offline local mode',
        false,
      );
    }

    const timeoutMs = reqOptions?.timeoutMs ?? this.defaultTimeoutMs;
    const headers = withByokHeaders({ 'Content-Type': 'application/json' });
    let lastError: GeminiBridgeError | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (reqOptions?.signal?.aborted) {
        throw new GeminiBridgeError('Request cancelled by caller.', 499, 'Cancelled', false);
      }

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);
      const onCallerAbort = () => controller.abort(reqOptions?.signal?.reason);
      reqOptions?.signal?.addEventListener('abort', onCallerAbort, { once: true });

      try {
        const res = await this.fetchFn(`${this.baseUrl}${path}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        let data: { error?: string; hint?: string } & Partial<T>;
        try {
          data = (await res.json()) as { error?: string; hint?: string } & Partial<T>;
        } catch {
          data = { error: `Malformed JSON response (HTTP ${res.status})` };
        }

        if (!res.ok) {
          const retryable = isRetryableStatus(res.status);
          const err = new GeminiBridgeError(
            data.error || `Request failed with status ${res.status}`,
            res.status,
            data.hint,
            retryable,
          );
          if (res.status === 401 || res.status === 403 || res.status === 400 || res.status === 409) {
            // Authorization / validation failures fail closed immediately without retry
            throw err;
          }
          if (res.status >= 500 || res.status === 429) {
            this.circuitBreaker.recordFailure();
          }
          lastError = err;
          if (retryable && attempt < this.maxRetries) {
            await sleepWithAbort(this.retryDelayMs * (attempt + 1), reqOptions?.signal);
            continue;
          }
          throw err;
        }

        this.circuitBreaker.recordSuccess();
        return data as T;
      } catch (err) {
        if (err instanceof GeminiBridgeError) {
          throw err;
        }
        const isAbort =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('timed out'));
        if (reqOptions?.signal?.aborted) {
          throw new GeminiBridgeError('Request cancelled by caller.', 499, 'Cancelled', false);
        }
        this.circuitBreaker.recordFailure();
        const wrapped = new GeminiBridgeError(
          isAbort
            ? `Provider request timed out after ${timeoutMs}ms`
            : err instanceof Error
              ? err.message
              : 'Network error',
          isAbort ? 504 : 503,
          isAbort ? 'Increase timeout or switch to local offline model' : 'Check network connectivity',
          true,
        );
        lastError = wrapped;
        if (attempt < this.maxRetries) {
          await sleepWithAbort(this.retryDelayMs * (attempt + 1), reqOptions?.signal);
          continue;
        }
        throw wrapped;
      } finally {
        clearTimeout(timeoutHandle);
        reqOptions?.signal?.removeEventListener('abort', onCallerAbort);
      }
    }

    throw lastError ?? new GeminiBridgeError('Exhausted retry budget.', 503);
  }

  chat(
    params: {
      model: string;
      backend?: BrainBackendType;
      systemInstruction: string;
      history: ChatTurnInput[];
      message: string;
      attachment?: { data: string; mimeType: string };
    },
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<ChatResponsePayload> {
    return this.postJson<ChatResponsePayload>('/api/gemini/chat', params, reqOptions);
  }

  /**
   * Executes a chat request with an explicit, observable fallback hook (never silent).
   * Fail-closed auth errors (401/403) propagate without falling back.
   */
  async chatWithFallback(
    params: {
      model: string;
      backend?: BrainBackendType;
      systemInstruction: string;
      history: ChatTurnInput[];
      message: string;
      attachment?: { data: string; mimeType: string };
    },
    fallbackFn: (reason: string) => Promise<string>,
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<ChatResponsePayload> {
    try {
      const result = await this.chat(params, reqOptions);
      return { ...result, fallbackUsed: false };
    } catch (err) {
      if (err instanceof GeminiBridgeError && (err.status === 401 || err.status === 403)) {
        throw err;
      }
      const reason = scrubSecrets(err instanceof Error ? err.message : 'Primary backend unavailable');
      const fallbackText = await fallbackFn(reason);
      return {
        text: fallbackText,
        model: 'local_fallback',
        backend: 'local_archive',
        elapsedMs: 1,
        fallbackUsed: true,
        fallbackReason: reason,
      };
    }
  }

  teardownAudit(
    params: {
      targetLabel: string;
      sourceContext: string;
      mode?: 'self_audit' | 'public_asset_inventory';
    },
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<TeardownResponsePayload> {
    return this.postJson<TeardownResponsePayload>('/api/mercurysi/teardown', params, reqOptions);
  }

  reasonAudit(
    params: {
      mode: 'deep' | 'fast';
      prompt: string;
      contextJson?: string;
    },
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<ReasonAuditResponsePayload> {
    return this.postJson<ReasonAuditResponsePayload>('/api/gemini/reason-audit', params, reqOptions);
  }

  generateGenUiCard(
    params: {
      caseTitle: string;
      nodeText: string;
      unlockedClues: string[];
    },
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<GenUiCardResponsePayload> {
    return this.postJson<GenUiCardResponsePayload>('/api/gemini/genui-card', params, reqOptions);
  }

  transcribeAudio(
    params: {
      audioBase64: string;
      mimeType: string;
      instruction?: string;
    },
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<TranscribeResponsePayload> {
    return this.postJson<TranscribeResponsePayload>('/api/gemini/transcribe', params, reqOptions);
  }

  analyzeImage(
    params: {
      imageBase64: string;
      mimeType: string;
      prompt?: string;
    },
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<VisionAnalysisResponsePayload> {
    return this.postJson<VisionAnalysisResponsePayload>('/api/gemini/analyze-image', params, reqOptions);
  }

  analyzeVideo(
    params: {
      videoBase64: string;
      mimeType: string;
      prompt?: string;
    },
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<VisionAnalysisResponsePayload> {
    return this.postJson<VisionAnalysisResponsePayload>('/api/gemini/analyze-video', params, reqOptions);
  }

  generateImage(
    params: {
      prompt: string;
      aspectRatio: string;
      model: 'gemini-nano-banana-2.1' | 'gemini-3-pro-image-preview';
    },
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<ImageGenResponsePayload> {
    return this.postJson<ImageGenResponsePayload>('/api/gemini/generate-image', params, reqOptions);
  }

  generateVideo(
    params: {
      prompt: string;
      aspectRatio: '16:9' | '9:16';
    },
    reqOptions?: GeminiBridgeRequestOptions,
  ): Promise<VideoGenResponsePayload> {
    return this.postJson<VideoGenResponsePayload>('/api/gemini/generate-video', params, reqOptions);
  }
}

export const geminiBridge = new GeminiBridgeClient();
