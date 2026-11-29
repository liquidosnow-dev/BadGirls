export type TrustedWidgetType =
  | 'CaseSummaryCard'
  | 'EvidenceSpotlight'
  | 'TimelineBeat'
  | 'SuspectDossier';

export interface CaseSummaryCardWidget {
  type: 'CaseSummaryCard';
  title: string;
  subtitle: string;
  riskLevel: 'Nominal' | 'Elevated' | 'Critical';
  recommendedAction: string;
  referenceUrl?: string;
}

export interface EvidenceSpotlightWidget {
  type: 'EvidenceSpotlight';
  clueTitle: string;
  category: string;
  cryptographicNote: string;
  referenceUrl?: string;
}

export interface TimelineBeatWidget {
  type: 'TimelineBeat';
  timestamp: string;
  actor: string;
  eventSummary: string;
  referenceUrl?: string;
}

export interface SuspectDossierWidget {
  type: 'SuspectDossier';
  name: string;
  role: string;
  alibiStatus: 'Verified' | 'Unverified' | 'Contradicted';
  keyObservation: string;
  referenceUrl?: string;
}

export type TrustedGenUIWidget =
  | CaseSummaryCardWidget
  | EvidenceSpotlightWidget
  | TimelineBeatWidget
  | SuspectDossierWidget;

export interface GenUIValidationResult {
  valid: boolean;
  widgets: TrustedGenUIWidget[];
  rejectedCount: number;
  errors: string[];
}

export interface UriValidationResult {
  safe: boolean;
  normalizedUri?: string;
  reason?: string;
}

export const GENUI_MAX_ITEMS = 32;
export const GENUI_MAX_PAYLOAD_BYTES = 65_536;

function isPrivateOrMetadataHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower || lower === 'localhost' || lower.endsWith('.local') || lower === '::1') {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((o) => o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

/**
 * Validates URIs fail-closed against javascript/data/file smuggling, multi-pass
 * percent-encoding bypasses, embedded credentials, and SSRF loopback/metadata hosts.
 */
export function validateSafeUri(
  rawUri: unknown,
  options?: { allowDataImage?: boolean; allowedHosts?: string[] },
): UriValidationResult {
  if (typeof rawUri !== 'string') {
    return { safe: false, reason: 'URI must be a string.' };
  }
  const trimmed = rawUri.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { safe: false, reason: 'URI is empty or exceeds maximum length (2048).' };
  }

  // Strip ASCII control/whitespace characters when checking obfuscated scheme smuggling
  const strippedControls = trimmed.replace(/[\u0000-\u001f\u007f\s]+/g, '');
  let decoded = strippedControls;
  for (let pass = 0; pass < 3; pass++) {
    try {
      const next = decodeURIComponent(decoded).replace(/[\u0000-\u001f\u007f\s]+/g, '');
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }

  const lowerDecoded = decoded.toLowerCase();
  if (
    lowerDecoded.startsWith('javascript:') ||
    lowerDecoded.startsWith('vbscript:') ||
    lowerDecoded.startsWith('file:')
  ) {
    return { safe: false, reason: 'Blocked unsafe URI scheme.' };
  }
  if (lowerDecoded.startsWith('data:')) {
    if (options?.allowDataImage && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
      return { safe: true, normalizedUri: trimmed };
    }
    return { safe: false, reason: 'Blocked data: URI payload.' };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { safe: false, reason: `Disallowed URI scheme "${parsed.protocol}"; https: required.` };
    }
    if (parsed.username || parsed.password) {
      return { safe: false, reason: 'Embedded credentials in URI are forbidden.' };
    }
    if (isPrivateOrMetadataHost(parsed.hostname)) {
      return { safe: false, reason: `Blocked private/loopback/metadata host "${parsed.hostname}".` };
    }
    if (
      options?.allowedHosts &&
      options.allowedHosts.length > 0 &&
      !options.allowedHosts.includes(parsed.hostname.toLowerCase())
    ) {
      return { safe: false, reason: `Host "${parsed.hostname}" is outside allowedHosts allowlist.` };
    }
    return { safe: true, normalizedUri: parsed.toString() };
  } catch {
    return { safe: false, reason: 'Malformed URI syntax.' };
  }
}

function sanitizeText(val: unknown, maxLen = 280): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function validateGenUIPayload(raw: unknown): GenUIValidationResult {
  try {
    const serialized = JSON.stringify(raw);
    if (serialized && serialized.length > GENUI_MAX_PAYLOAD_BYTES) {
      return {
        valid: false,
        widgets: [],
        rejectedCount: 1,
        errors: [`Payload exceeds maximum size limit (${GENUI_MAX_PAYLOAD_BYTES} bytes).`],
      };
    }
  } catch {
    return {
      valid: false,
      widgets: [],
      rejectedCount: 1,
      errors: ['Unserializable GenUI payload rejected.'],
    };
  }

  const items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  const widgets: TrustedGenUIWidget[] = [];
  const errors: string[] = [];
  let rejectedCount = 0;

  if (items.length === 0 || items.length > GENUI_MAX_ITEMS) {
    return {
      valid: false,
      widgets: [],
      rejectedCount: 1,
      errors: [
        items.length === 0
          ? 'Payload must be a JSON object or array of trusted catalog widgets.'
          : `Payload exceeds maximum item budget (${GENUI_MAX_ITEMS}).`,
      ],
    };
  }

  const resolveOptionalReferenceUri = (item: Record<string, unknown>, idx: number): { ok: boolean; normalized?: string } => {
    const rawRef = item.referenceUrl ?? item.evidenceUri;
    if (rawRef === undefined || rawRef === null || rawRef === '') {
      return { ok: true };
    }
    const check = validateSafeUri(rawRef);
    if (!check.safe) {
      rejectedCount++;
      errors.push(`Widget #${idx} rejected unsafe URI: ${check.reason}`);
      return { ok: false };
    }
    return { ok: true, normalized: check.normalizedUri };
  };

  for (let i = 0; i < items.length; i++) {
    const item = items[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      rejectedCount++;
      errors.push(`Item #${i} is not an object.`);
      continue;
    }

    const type = item.type;
    switch (type) {
      case 'CaseSummaryCard': {
        const uriCheck = resolveOptionalReferenceUri(item, i);
        if (!uriCheck.ok) break;
        const title = sanitizeText(item.title, 100);
        const subtitle = sanitizeText(item.subtitle, 240);
        const recommendedAction = sanitizeText(item.recommendedAction, 160);
        const risk =
          item.riskLevel === 'Nominal' ||
          item.riskLevel === 'Elevated' ||
          item.riskLevel === 'Critical'
            ? item.riskLevel
            : 'Elevated';
        if (!title || !subtitle) {
          rejectedCount++;
          errors.push(`CaseSummaryCard #${i} missing title or subtitle.`);
        } else {
          widgets.push({
            type: 'CaseSummaryCard',
            title,
            subtitle,
            riskLevel: risk,
            recommendedAction: recommendedAction || 'Inspect active dialogue choices.',
            ...(uriCheck.normalized ? { referenceUrl: uriCheck.normalized } : {}),
          });
        }
        break;
      }
      case 'EvidenceSpotlight': {
        const uriCheck = resolveOptionalReferenceUri(item, i);
        if (!uriCheck.ok) break;
        const clueTitle = sanitizeText(item.clueTitle, 100);
        const category = sanitizeText(item.category, 50) || 'Cryptographic';
        const cryptographicNote = sanitizeText(item.cryptographicNote, 240);
        if (!clueTitle || !cryptographicNote) {
          rejectedCount++;
          errors.push(`EvidenceSpotlight #${i} missing clueTitle or cryptographicNote.`);
        } else {
          widgets.push({
            type: 'EvidenceSpotlight',
            clueTitle,
            category,
            cryptographicNote,
            ...(uriCheck.normalized ? { referenceUrl: uriCheck.normalized } : {}),
          });
        }
        break;
      }
      case 'TimelineBeat': {
        const uriCheck = resolveOptionalReferenceUri(item, i);
        if (!uriCheck.ok) break;
        const timestamp = sanitizeText(item.timestamp, 24) || '00:00';
        const actor = sanitizeText(item.actor, 80);
        const eventSummary = sanitizeText(item.eventSummary, 240);
        if (!actor || !eventSummary) {
          rejectedCount++;
          errors.push(`TimelineBeat #${i} missing actor or eventSummary.`);
        } else {
          widgets.push({
            type: 'TimelineBeat',
            timestamp,
            actor,
            eventSummary,
            ...(uriCheck.normalized ? { referenceUrl: uriCheck.normalized } : {}),
          });
        }
        break;
      }
      case 'SuspectDossier': {
        const uriCheck = resolveOptionalReferenceUri(item, i);
        if (!uriCheck.ok) break;
        const name = sanitizeText(item.name, 80);
        const role = sanitizeText(item.role, 80) || 'Witness';
        const keyObservation = sanitizeText(item.keyObservation, 240);
        const alibiStatus =
          item.alibiStatus === 'Verified' ||
          item.alibiStatus === 'Unverified' ||
          item.alibiStatus === 'Contradicted'
            ? item.alibiStatus
            : 'Unverified';
        if (!name || !keyObservation) {
          rejectedCount++;
          errors.push(`SuspectDossier #${i} missing name or keyObservation.`);
        } else {
          widgets.push({
            type: 'SuspectDossier',
            name,
            role,
            alibiStatus,
            keyObservation,
            ...(uriCheck.normalized ? { referenceUrl: uriCheck.normalized } : {}),
          });
        }
        break;
      }
      default: {
        rejectedCount++;
        errors.push(`Blocked untrusted widget type "${String(type)}". Only catalog components are allowed.`);
      }
    }
  }

  return {
    valid: widgets.length > 0 && rejectedCount === 0,
    widgets,
    rejectedCount,
    errors,
  };
}
