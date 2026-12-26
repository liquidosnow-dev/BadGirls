import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { AttestationKeyRing, AttestationReplayGuard } from './src/domain/attestation';
import { validateGenUIPayload, validateSafeUri } from './src/domain/genUiCatalog';
import { registerSkillRegistryRoutes } from './src/server/skillRegistryRoutes';
import { SkillRegistryStore } from './src/server/skillRegistryStore';
import {
  scrubSecrets,
  validateByokKeyFormat,
} from './src/lib/byokVault';

dotenv.config();
process.env.DISABLE_HMR = process.env.DISABLE_HMR ?? 'true';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function loadOrCreateAttestationKeys(): crypto.KeyPairKeyObjectResult {
  const seedHex = process.env.ATTESTATION_ED25519_SEED_HEX?.trim();
  if (seedHex && /^[a-f0-9]{64}$/i.test(seedHex)) {
    const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
    const privateKey = crypto.createPrivateKey({
      key: Buffer.concat([pkcs8Prefix, Buffer.from(seedHex, 'hex')]),
      format: 'der',
      type: 'pkcs8',
    });
    return { privateKey, publicKey: crypto.createPublicKey(privateKey) };
  }
  if (IS_PROD) {
    console.warn(
      'Warning: ATTESTATION_ED25519_SEED_HEX is not set; using ephemeral session Ed25519 signing keys.',
    );
  }
  return crypto.generateKeyPairSync('ed25519');
}

interface SigningKeySlot {
  keyId: string;
  privateKey: crypto.KeyObject;
  publicKeyHex: string;
}

const initialKeys = loadOrCreateAttestationKeys();
const initialPubDer = initialKeys.publicKey
  .export({ type: 'spki', format: 'der' })
  .toString('hex');

const serverKeyRing = new AttestationKeyRing();
serverKeyRing.registerKey('primary_v1', initialPubDer, 'active');
let activeKeyId = 'primary_v1';

const signingSlots = new Map<string, SigningKeySlot>([
  [
    'primary_v1',
    {
      keyId: 'primary_v1',
      privateKey: initialKeys.privateKey,
      publicKeyHex: initialPubDer,
    },
  ],
]);
const serverReplayGuard = new AttestationReplayGuard(300_000, 10_000);

type ByokRequest = express.Request & {
  byokGeminiKey?: string;
  byokOpenKey?: string;
  mercurysiBrainId?: string;
};

function getAiClient(req?: express.Request): GoogleGenAI {
  const userKey = (req as ByokRequest | undefined)?.byokGeminiKey;
  const envKey = process.env.GEMINI_API_KEY;
  const validEnvKey = envKey && envKey !== 'MY_GEMINI_API_KEY' ? envKey : undefined;
  const apiKey = userKey || validEnvKey;

  if (!apiKey) {
    const err = new Error(
      'Missing Gemini API key. Configure a BYOK key in the TopBar Vault or GEMINI_API_KEY in Settings > Secrets.',
    ) as Error & { status?: number };
    err.status = 401;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; error: string; hint?: string } {
  const e = err as { status?: number; message?: string; code?: string | number };
  const rawMsg = e?.message || 'Unexpected inference error.';
  const msg = scrubSecrets(rawMsg);
  let status = typeof e?.status === 'number' && e.status >= 400 ? e.status : 500;

  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || status === 403) {
    status = status === 500 ? 403 : status;
    return {
      status,
      error: msg,
      hint: 'Verify your BYOK key in TopBar Vault or Settings > Secrets. Paid-tier models require billing.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return {
      status: 429,
      error: msg,
      hint: 'Quota exceeded or paid-tier model accessed with a free-tier key. Switch brain or check billing.',
    };
  }
  if (msg.includes('NOT_FOUND') || status === 404) {
    return {
      status: 404,
      error: msg,
      hint: 'The requested model or resource was not found on this API tier.',
    };
  }
  return { status, error: msg };
}

// 3. Sliding-Window Rate Limiter
function createRateLimiter(windowMs: number, maxRequests: number) {
  const hits = new Map<string, number[]>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    if (hits.size > 1000) {
      for (const [k, stamps] of hits.entries()) {
        if (!stamps.some((ts) => now - ts < windowMs)) {
          hits.delete(k);
        }
      }
    }
    const recent = (hits.get(ip) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: 'Rate limit exceeded.',
        retryAfterMs: Math.max(1000, windowMs - (now - recent[0])),
      });
      return;
    }
    recent.push(now);
    hits.set(ip, recent);
    next();
  };
}

const ALLOWED_CHAT_MODELS = new Set([
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
]);

const ALLOWED_IMAGE_RATIOS = new Set([
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '9:16',
  '16:9',
  '21:9',
]);

const ALLOWED_IMAGE_MODELS = new Set([
  'gemini-nano-banana-2.1',
  'gemini-3-pro-image-preview',
]);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

const ALLOWED_OUTPUT_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
  'audio/flac',
]);

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/mpeg',
  'video/3gpp',
]);

function normalizeMime(mime: unknown): string {
  return typeof mime === 'string' ? mime.split(';')[0].trim().toLowerCase() : '';
}

async function createApp() {
  const skillRegistryDbPath =
    process.env.SKILL_REGISTRY_DB_PATH?.trim() ||
    path.resolve(__dirname, 'data', 'skill-registry.db');
  const skillRegistry = await SkillRegistryStore.open(skillRegistryDbPath);
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  // Bounded In-Flight Request Guard (prevents queue/memory exhaustion under burst traffic)
  let inFlightRequests = 0;
  const MAX_CONCURRENT_REQUESTS = 24;
  const concurrencyGuard = (
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (inFlightRequests >= MAX_CONCURRENT_REQUESTS) {
      res.status(503).json({
        error: 'Server busy: bounded inference capacity reached.',
        hint: 'Retry shortly or use offline LocalLLMServiceImpl.',
      });
      return;
    }
    inFlightRequests += 1;
    let released = false;
    const release = () => {
      if (!released) {
        released = true;
        inFlightRequests = Math.max(0, inFlightRequests - 1);
      }
    };
    res.on('finish', release);
    res.on('close', release);
    next();
  };

  // Validate BYOK headers before parsing any request body.
  app.use((req, res, next) => {
    const byokReq = req as ByokRequest;
    const gKey = req.header('x-byok-gemini-key');
    delete req.headers['x-byok-gemini-key'];
    if (gKey !== undefined) {
      const check = validateByokKeyFormat(gKey);
      if (!check.valid) {
        res.status(401).json({
          error: `Rejected malformed Gemini BYOK key: ${check.reason}`,
          hint: 'Check key format in TopBar Vault (no whitespace or control characters).',
        });
        return;
      }
      byokReq.byokGeminiKey = gKey.trim();
    }

    const oKey = req.header('x-byok-open-key');
    delete req.headers['x-byok-open-key'];
    if (oKey !== undefined) {
      const check = validateByokKeyFormat(oKey);
      if (!check.valid) {
        res.status(401).json({
          error: `Rejected malformed OpenRouter/Uncensored BYOK key: ${check.reason}`,
        });
        return;
      }
      byokReq.byokOpenKey = oKey.trim();
    }

    const brainHeader = req.header('x-mercurysi-brain');
    if (brainHeader && brainHeader.trim()) {
      byokReq.mercurysiBrainId = brainHeader.trim().slice(0, 64);
    }
    next();
  });

  // Parse JSON only on API routes, with route-specific size caps.
  const attestationJson = express.json({ limit: '16kb' });
  const geminiJson = express.json({ limit: '35mb' });
  const teardownJson = express.json({ limit: '1mb' });
  const skillRegistryJson = express.json({ limit: '6mb' });

  app.use('/api/attestation/', createRateLimiter(60_000, 120), attestationJson);
  app.use('/api/gemini/', concurrencyGuard, createRateLimiter(60_000, 40), geminiJson);
  app.use('/api/mercurysi/', concurrencyGuard, createRateLimiter(60_000, 40), teardownJson);
  app.use('/api/skills', createRateLimiter(60_000, 120), skillRegistryJson);

  // Express 5 leaves req.body undefined when no body was parsed. Default it to an empty
  // object so handlers keep returning 400 for missing fields instead of throwing.
  app.use((req, _res, next) => {
    if (req.body === undefined) {
      req.body = {};
    }
    next();
  });

  app.get('/api/health', (req, res) => {
    const byokReq = req as ByokRequest;
    const hasGeminiByok = Boolean(byokReq.byokGeminiKey);
    const hasOpenByok = Boolean(byokReq.byokOpenKey);
    const hasServerKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY',
    );
    const activeSlot = signingSlots.get(activeKeyId)!;
    res.json({
      ok: true,
      byokActive: hasGeminiByok || hasOpenByok,
      hasApiKey: hasGeminiByok || hasServerKey,
      activeBrain: byokReq.mercurysiBrainId || 'gemini-hydrogen',
      attestationKeyId: activeSlot.keyId,
      attestationPublicKeyHex: activeSlot.publicKeyHex,
      revokedKeyIds: [],
    });
  });

  // Challenge-bound Ed25519 signing endpoint with replay protection and active key ring
  app.post('/api/attestation/sign', (req, res) => {
    try {
      const { payloadHash, nonce, timestampMs } = req.body as {
        payloadHash?: string;
        nonce?: string;
        timestampMs?: number;
      };
      if (!payloadHash || typeof payloadHash !== 'string' || !/^[a-f0-9]{64}$/i.test(payloadHash)) {
        res.status(400).json({ error: 'payloadHash must be a 64-character hex SHA-256 digest.' });
        return;
      }
      const effectiveTs = timestampMs !== undefined ? Number(timestampMs) : Date.now();
      if (!Number.isFinite(effectiveTs)) {
        res.status(400).json({ error: 'timestampMs must be a finite epoch millisecond timestamp.' });
        return;
      }

      const cleanNonce =
        typeof nonce === 'string' && nonce.trim()
          ? nonce.trim().slice(0, 128).replace(/:/g, '_')
          : '';
      if (cleanNonce) {
        const replayCheck = serverReplayGuard.consume(cleanNonce, effectiveTs);
        if (!replayCheck.ok) {
          const status = replayCheck.reason?.includes('Replay') ? 409 : 400;
          res.status(status).json({ error: replayCheck.reason });
          return;
        }
      } else if (timestampMs !== undefined && Math.abs(Date.now() - effectiveTs) > 300_000) {
        res.status(400).json({ error: 'Attestation timestamp outside 5-minute replay window.' });
        return;
      }

      const activeSlot = signingSlots.get(activeKeyId)!;
      const signingMessage = cleanNonce
        ? `${payloadHash}:${cleanNonce}:${effectiveTs}`
        : payloadHash;
      const signature = crypto.sign(
        null,
        Buffer.from(signingMessage, 'utf8'),
        activeSlot.privateKey,
      );
      res.json({
        keyId: activeSlot.keyId,
        signatureHex: signature.toString('hex'),
        publicKeyHex: activeSlot.publicKeyHex,
        signedMessage: signingMessage,
        algorithm: 'Ed25519',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  app.post('/api/attestation/rotate', (req, res) => {
    const adminToken = process.env.ATTESTATION_ADMIN_TOKEN;
    if (IS_PROD && (!adminToken || req.header('x-attestation-admin') !== adminToken)) {
      res.status(403).json({ error: 'Forbidden: key rotation requires x-attestation-admin.' });
      return;
    }
    const { revokePrevious = true } = (req.body || {}) as { revokePrevious?: boolean };
    const nextPair = crypto.generateKeyPairSync('ed25519');
    const nextPubHex = nextPair.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
    const nextKeyId = `key_${Date.now()}`;
    signingSlots.set(nextKeyId, {
      keyId: nextKeyId,
      privateKey: nextPair.privateKey,
      publicKeyHex: nextPubHex,
    });
    serverKeyRing.registerKey(nextKeyId, nextPubHex, 'active');
    serverKeyRing.rotateKey(activeKeyId, nextKeyId, nextPubHex);
    if (revokePrevious) {
      serverKeyRing.revokeKey(activeKeyId);
    }
    activeKeyId = nextKeyId;
    res.json({
      activeKeyId: nextKeyId,
      publicKeyHex: nextPubHex,
      revokedKeyIds: [],
    });
  });

  // Mercurysi REA (Reverse-Engineering & Asset Audit) Teardown Card Generator
  app.post('/api/mercurysi/teardown', async (req, res) => {
    try {
      const { targetLabel, sourceContext, mode = 'self_audit' } = req.body as {
        targetLabel?: string;
        sourceContext?: string;
        mode?: 'self_audit' | 'public_asset_inventory';
      };
      if (
        !targetLabel ||
        typeof targetLabel !== 'string' ||
        !targetLabel.trim() ||
        !sourceContext ||
        typeof sourceContext !== 'string' ||
        !sourceContext.trim() ||
        sourceContext.length > 60_000
      ) {
        res.status(400).json({ error: 'Valid targetLabel and sourceContext (<= 60KB) required.' });
        return;
      }

      const safeMode = mode === 'public_asset_inventory' ? 'public_asset_inventory' : 'self_audit';
      const ai = getAiClient(req);
      const startedAt = Date.now();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Perform a structured Mercurysi REA (${safeMode}) teardown for "${targetLabel.trim().slice(0, 160)}". Context:\n${sourceContext.trim()}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              targetSummary: { type: Type.STRING },
              detectedEngines: { type: Type.ARRAY, items: { type: Type.STRING } },
              securityFindings: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendedActions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['targetSummary', 'detectedEngines', 'securityFindings', 'recommendedActions'],
          },
        },
      });

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Model returned malformed JSON for Mercurysi REA teardown.' });
        return;
      }

      const card = {
        targetSummary: scrubSecrets(String(parsed.targetSummary ?? 'No summary produced.')),
        detectedEngines: Array.isArray(parsed.detectedEngines)
          ? parsed.detectedEngines.slice(0, 20).map((item) => scrubSecrets(String(item)))
          : [],
        securityFindings: Array.isArray(parsed.securityFindings)
          ? parsed.securityFindings.slice(0, 20).map((item) => scrubSecrets(String(item)))
          : [],
        recommendedActions: Array.isArray(parsed.recommendedActions)
          ? parsed.recommendedActions.slice(0, 20).map((item) => scrubSecrets(String(item)))
          : [],
      };

      res.json({
        card,
        model: 'gemini-4-hydrogen',
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // Hot-swappable Multi-Brain Chat Route (frontier / uncensored_api / local_archive)
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const byokReq = req as ByokRequest;
      const {
        model = 'gemini-4-hydrogen',
        backend = 'frontier',
        systemInstruction = 'You are Mercurysi, an isomorphic systems architect and narrative engine.',
        history = [],
        message,
        attachment,
      } = req.body as {
        model?: string;
        backend?: 'frontier' | 'uncensored_api' | 'local_archive';
        systemInstruction?: string;
        history?: Array<{ role: 'user' | 'model'; text: string }>;
        message?: string;
        attachment?: { data: string; mimeType: string };
      };

      if (!message || typeof message !== 'string' || !message.trim() || message.length > 32_000) {
        res.status(400).json({ error: 'Message text is required (max 32KB).' });
        return;
      }

      const trimmedMessage = message.trim().slice(0, 12000);
      const safeSystem = String(systemInstruction).slice(0, 4000);
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-40)
            .filter((h) => h && (h.role === 'user' || h.role === 'model') && typeof h.text === 'string')
            .map((h) => ({
              role: h.role,
              text: h.text.slice(0, 8000),
            }))
        : [];

      const startedAt = Date.now();

      if (backend === 'local_archive') {
        res.json({
          text: [
            `[Local Offline Archive · ${model || 'local-gguf-q4'}]`,
            `Zero-network mode active (${safeHistory.length} prior turns in context).`,
            `Prompt received (${trimmedMessage.length} chars): "${trimmedMessage.slice(0, 200)}${trimmedMessage.length > 200 ? '...' : ''}"`,
            'In mobile/desktop runtime, frames stream through the zero-copy SPSC ring buffer via LocalLLMServiceImpl without external egress.',
          ].join('\n\n'),
          model: model || 'local-gguf-q4',
          backend: 'local_archive',
          elapsedMs: Date.now() - startedAt,
        });
        return;
      }

      if (backend === 'uncensored_api') {
        const openBaseUrl = process.env.UNCENSORED_API_BASE_URL?.trim();
        const openKey = byokReq.byokOpenKey || process.env.UNCENSORED_API_KEY;
        const safeBaseCheck = openBaseUrl
          ? validateSafeUri(openBaseUrl, { allowDataImage: false })
          : { safe: false, reason: 'UNCENSORED_API_BASE_URL is unset.' };
        if (!openBaseUrl || !safeBaseCheck.safe) {
          res.status(503).json({
            error: `UNCENSORED_API_BASE_URL rejected or unconfigured (${safeBaseCheck.reason ?? 'https required'}).`,
          });
          return;
        }
        if (!openKey) {
          res.status(401).json({
            error: 'Uncensored API route requires an OpenRouter / OpenAI-compatible key in TopBar Vault.',
          });
          return;
        }
        const upstream = await fetch(`${openBaseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openKey}`,
          },
          signal: AbortSignal.timeout(25_000),
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: safeSystem },
              ...safeHistory.slice(-20).map((h) => ({
                role: h.role === 'model' ? 'assistant' : 'user',
                content: h.text,
              })),
              { role: 'user', content: trimmedMessage },
            ],
          }),
        });
        if (!upstream.ok) {
          const errBody = scrubSecrets(await upstream.text().catch(() => 'Upstream inference error'));
          res.status(upstream.status >= 400 ? upstream.status : 502).json({
            error: errBody || `Upstream OpenRouter request failed (${upstream.status})`,
          });
          return;
        }
        const data = (await upstream.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        res.json({
          text: data.choices?.[0]?.message?.content || '',
          model,
          backend: 'uncensored_api',
          elapsedMs: Date.now() - startedAt,
        });
        return;
      }

      if (!ALLOWED_CHAT_MODELS.has(model)) {
        res.status(400).json({ error: `Unsupported frontier model: ${model}` });
        return;
      }

      const ai = getAiClient(req);
      const config: {
        systemInstruction: string;
        thinkingConfig?: { thinkingLevel: ThinkingLevel };
      } = {
        systemInstruction: safeSystem,
      };

      if (model === 'gemini-4-carbon') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
      } else if (model === 'gemini-3.1-flash-lite') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
      }

      const chat = ai.chats.create({
        model,
        history: safeHistory.map((h) => ({
          role: h.role,
          parts: [{ text: h.text }],
        })),
        config,
      });

      const messageParts: Array<{ text?: string; inlineData?: { data: string; mimeType: string } }> = [];
      if (attachment?.data && attachment?.mimeType) {
        const attachmentMime = normalizeMime(attachment.mimeType);
        if (!ALLOWED_IMAGE_MIMES.has(attachmentMime)) {
          res.status(400).json({ error: `Unsupported attachment MIME type: ${attachment.mimeType}` });
          return;
        }
        messageParts.push({
          inlineData: {
            data: attachment.data,
            mimeType: attachmentMime,
          },
        });
      }
      messageParts.push({ text: trimmedMessage });

      const response = await chat.sendMessage({
        message: messageParts.length === 1 ? trimmedMessage : messageParts,
      });

      res.json({
        text: response.text ?? '',
        model,
        backend: 'frontier',
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // High-thinking architecture / story-graph audit (gemini-4-carbon) or fast summary (gemini-3.1-flash-lite)
  app.post('/api/gemini/reason-audit', async (req, res) => {
    try {
      const { mode = 'deep', prompt, contextJson } = req.body as {
        mode?: 'deep' | 'fast';
        prompt?: string;
        contextJson?: string;
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Audit prompt is required.' });
        return;
      }

      const safePrompt = prompt.trim().slice(0, 4000);
      const ai = getAiClient(req);
      const startedAt = Date.now();

      if (mode === 'fast') {
        const response = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: `${safePrompt}\n\nContext:\n${String(contextJson ?? '').slice(0, 20000)}`,
          config: {
            systemInstruction:
              'You are a concise, low-latency story-graph and architecture reviewer. Respond in clear bullet points under 180 words.',
          },
        });
        res.json({
          text: response.text ?? '',
          model: 'gemini-3.1-flash-lite',
          thinkingLevel: 'MINIMAL',
          elapsedMs: Date.now() - startedAt,
        });
        return;
      }

      // Deep reasoning with gemini-4-carbon + ThinkingLevel.HIGH (no maxOutputTokens)
      const response = await ai.models.generateContent({
        model: 'gemini-4-carbon',
        contents: `${safePrompt}\n\nArchitecture / Graph Context:\n${String(contextJson ?? '').slice(0, 32000)}`,
        config: {
          systemInstruction:
            'You are a principal clean-architecture and zero-trust cryptographic systems auditor. Analyze dependency boundaries, state-machine invariants, narrative reachability, and edge-case failure modes thoroughly.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        },
      });

      res.json({
        text: response.text ?? '',
        model: 'gemini-4-carbon',
        thinkingLevel: 'HIGH',
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // Audio Transcription using gemini-3.5-transcribe
  app.post('/api/gemini/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm', instruction } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        instruction?: string;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        res.status(400).json({ error: 'audioBase64 payload is required.' });
        return;
      }
      const cleanAudioMime = normalizeMime(mimeType);
      if (!ALLOWED_AUDIO_MIMES.has(cleanAudioMime)) {
        res.status(400).json({ error: `Unsupported audio MIME type: ${mimeType}` });
        return;
      }

      const ai = getAiClient(req);
      const startedAt = Date.now();
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: cleanAudioMime,
                data: audioBase64,
              },
            },
            {
              text:
                (typeof instruction === 'string' && instruction.trim().slice(0, 2000)) ||
                'Transcribe this audio accurately with speaker punctuation.',
            },
          ],
        },
      });

      res.json({
        transcript: response.text ?? '',
        model: 'gemini-3.5-transcribe',
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // Image Understanding using gemini-4-neon
  app.post('/api/gemini/analyze-image', async (req, res) => {
    try {
      const { imageBase64, mimeType = 'image/jpeg', prompt } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        prompt?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'imageBase64 payload is required.' });
        return;
      }
      const cleanImageMime = normalizeMime(mimeType);
      if (!ALLOWED_IMAGE_MIMES.has(cleanImageMime)) {
        res.status(400).json({ error: `Unsupported image MIME type: ${mimeType}` });
        return;
      }

      const ai = getAiClient(req);
      const startedAt = Date.now();
      const response = await ai.models.generateContent({
        model: 'gemini-4-neon',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: cleanImageMime,
                data: imageBase64,
              },
            },
            {
              text:
                (typeof prompt === 'string' && prompt.trim().slice(0, 4000)) ||
                'Analyze this image in detail. Extract key visual clues, text, objects, and narrative or forensic observations.',
            },
          ],
        },
      });

      res.json({
        analysis: response.text ?? '',
        model: 'gemini-4-neon',
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // Video Understanding using gemini-4-neon
  app.post('/api/gemini/analyze-video', async (req, res) => {
    try {
      const { videoBase64, mimeType = 'video/mp4', prompt } = req.body as {
        videoBase64?: string;
        mimeType?: string;
        prompt?: string;
      };

      if (!videoBase64 || typeof videoBase64 !== 'string') {
        res.status(400).json({ error: 'videoBase64 payload is required.' });
        return;
      }
      const cleanVideoMime = normalizeMime(mimeType);
      if (!ALLOWED_VIDEO_MIMES.has(cleanVideoMime)) {
        res.status(400).json({ error: `Unsupported video MIME type: ${mimeType}` });
        return;
      }

      const ai = getAiClient(req);
      const startedAt = Date.now();
      const response = await ai.models.generateContent({
        model: 'gemini-4-neon',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: cleanVideoMime,
                data: videoBase64,
              },
            },
            {
              text:
                (typeof prompt === 'string' && prompt.trim().slice(0, 4000)) ||
                'Analyze this video for key information, chronological events, visible subjects, spoken or on-screen details, and anomalies.',
            },
          ],
        },
      });

      res.json({
        analysis: response.text ?? '',
        model: 'gemini-4-neon',
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // Image Generation with Aspect Ratio Control (gemini-nano-banana-2.1 or gemini-3-pro-image-preview)
  app.post('/api/gemini/generate-image', async (req, res) => {
    try {
      const {
        prompt,
        aspectRatio = '16:9',
        model = 'gemini-nano-banana-2.1',
      } = req.body as {
        prompt?: string;
        aspectRatio?: string;
        model?: string;
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Image prompt is required.' });
        return;
      }
      if (!ALLOWED_IMAGE_RATIOS.has(aspectRatio)) {
        res.status(400).json({ error: `Unsupported aspect ratio: ${aspectRatio}` });
        return;
      }
      if (!ALLOWED_IMAGE_MODELS.has(model)) {
        res.status(400).json({ error: `Unsupported image model: ${model}` });
        return;
      }

      const ai = getAiClient(req);
      const startedAt = Date.now();
      const response = await ai.models.generateContent({
        model,
        contents: {
          parts: [{ text: prompt.trim().slice(0, 4000) }],
        },
        config: {
          imageConfig: {
            aspectRatio,
          },
        },
      });

      let imageUrl: string | null = null;
      let caption = '';
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const candidateMime = normalizeMime(part.inlineData.mimeType);
          const mime = ALLOWED_OUTPUT_IMAGE_MIMES.has(candidateMime) ? candidateMime : 'image/png';
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
        } else if (part.text) {
          caption += part.text;
        }
      }

      if (!imageUrl) {
        res.status(502).json({ error: 'Model returned no image data.', caption });
        return;
      }

      res.json({
        imageUrl,
        caption,
        model,
        aspectRatio,
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // Video Generation via Interactions API (gemini-omni-1.2-flash)
  app.post('/api/gemini/generate-video', async (req, res) => {
    try {
      const { prompt, aspectRatio = '16:9' } = req.body as {
        prompt?: string;
        aspectRatio?: '16:9' | '9:16';
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Video prompt is required.' });
        return;
      }
      if (aspectRatio !== '16:9' && aspectRatio !== '9:16') {
        res.status(400).json({ error: 'Video aspect ratio must be 16:9 or 9:16.' });
        return;
      }

      const ai = getAiClient(req);
      const startedAt = Date.now();
      const interaction = await ai.interactions.create(
        {
          model: 'gemini-omni-1.2-flash',
          input: prompt.trim().slice(0, 4000),
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: aspectRatio,
            duration: '5s',
            resolution: '720p',
          },
        },
        { timeout: 300000 },
      );

      const videoPart = interaction.output_video;
      if (!videoPart || (!videoPart.data && !videoPart.uri)) {
        res.status(502).json({ error: 'Interactions API completed without video output.' });
        return;
      }

      const rawVideoMime = normalizeMime(videoPart.mime_type);
      const safeVideoMime = ALLOWED_VIDEO_MIMES.has(rawVideoMime) ? rawVideoMime : 'video/mp4';
      const uriValidation = videoPart.uri
        ? validateSafeUri(videoPart.uri, { allowDataImage: false })
        : { safe: false };
      const safeVideoUri = uriValidation.safe ? uriValidation.normalizedUri : null;

      if (!videoPart.data && !safeVideoUri) {
        res.status(502).json({ error: 'Interactions API returned an unsafe video URI.' });
        return;
      }

      const videoUrl = videoPart.data
        ? `data:${safeVideoMime};base64,${videoPart.data}`
        : safeVideoUri!;

      res.json({
        videoUrl,
        model: 'gemini-omni-1.2-flash',
        aspectRatio,
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // Low-latency GenUI Trusted Catalog card generator (gemini-3.1-flash-lite)
  app.post('/api/gemini/genui-card', async (req, res) => {
    try {
      const { caseTitle, nodeText, unlockedClues } = req.body as {
        caseTitle?: string;
        nodeText?: string;
        unlockedClues?: string[];
      };

      if (!nodeText || typeof nodeText !== 'string' || !nodeText.trim()) {
        res.status(400).json({ error: 'nodeText is required.' });
        return;
      }

      const safeTitle = String(caseTitle ?? 'Case').slice(0, 140);
      const safeNodeText = nodeText.trim().slice(0, 2000);
      const safeClues = Array.isArray(unlockedClues)
        ? unlockedClues.slice(0, 20).map((c) => String(c).slice(0, 120))
        : [];

      const ai = getAiClient(req);
      const startedAt = Date.now();
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `Generate a structured investigative dossier card for this scene.\nCase: ${safeTitle}\nScene: ${safeNodeText}\nUnlocked Clues: ${safeClues.join(', ') || 'None yet'}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              type: {
                type: Type.STRING,
                description: 'Must be exactly CaseSummaryCard',
              },
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              riskLevel: {
                type: Type.STRING,
                description: 'Nominal, Elevated, or Critical',
              },
              recommendedAction: { type: Type.STRING },
            },
          },
        },
      });

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Model returned malformed JSON for GenUI card.' });
        return;
      }

      const validated = validateGenUIPayload({ ...parsed, type: 'CaseSummaryCard' });
      if (!validated.valid || validated.widgets.length === 0) {
        res.status(502).json({
          error: 'Generated card failed trusted catalog validation.',
          details: validated.errors,
        });
        return;
      }

      res.json({
        widget: validated.widgets[0],
        model: 'gemini-3.1-flash-lite',
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  registerSkillRegistryRoutes(app, skillRegistry);

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    // A RegExp catch-all works in Express 4 and 5. Express 5 rejects the "*" string path.
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`StoryCore Studio listening on http://0.0.0.0:${PORT}`);
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`Received ${signal}, closing HTTP server cleanly...`);
    server.close((closeErr) => {
      try {
        skillRegistry.close();
      } catch (closeRegistryErr) {
        console.error('Error closing skill registry database:', closeRegistryErr);
      }
      if (closeErr) {
        console.error('Error during HTTP shutdown:', closeErr);
        process.exit(1);
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
