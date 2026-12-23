import { LIQUID_GLASS_FRAGMENT_SHADER, LIQUID_GLASS_VERTEX_SHADER } from './shaders';

const SOURCE_COMMIT =
  (typeof import.meta.env !== 'undefined' && import.meta.env.VITE_SOURCE_COMMIT) || 'unknown';

export type RuntimeEvidenceState = 'verified' | 'active' | 'stale' | 'failed' | 'unverified' | 'unknown';

export interface RuntimeEvidence {
  state: RuntimeEvidenceState;
  permission: 'local-browser-canvas';
  observedAt: string | null;
  freshUntil: string | null;
  browser: string;
  webgl2Available: boolean;
  shaderCompile: 'passed' | 'failed' | 'unknown';
  programLink: 'passed' | 'failed' | 'unknown';
  renderer: string | null;
  extensions: string[];
  limits: Record<string, number>;
  frameTimeMs: number | null;
  contextEvents: Array<'lost' | 'restored'>;
  diagnostics: string[];
  sourceCommit: string;
  shaderDigest: string | null;
}

export const CONTEXT_RESTORED_NOTE = 'WebGL context restored; resources reconstructed';

const UNKNOWN_EVIDENCE: RuntimeEvidence = {
  state: 'unknown',
  permission: 'local-browser-canvas',
  observedAt: null,
  freshUntil: null,
  browser: typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent,
  webgl2Available: false,
  shaderCompile: 'unknown',
  programLink: 'unknown',
  renderer: null,
  extensions: [],
  limits: {},
  frameTimeMs: null,
  contextEvents: [],
  diagnostics: [],
  sourceCommit: SOURCE_COMMIT,
  shaderDigest: null,
};

function compile(gl: WebGL2RenderingContext, type: number, source: string): { shader: WebGLShader | null; diagnostics: string[] } {
  const shader = gl.createShader(type);
  if (!shader) return { shader: null, diagnostics: ['shader allocation failed'] };
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const diagnostics = [gl.getShaderInfoLog(shader) || 'shader compilation failed'];
    gl.deleteShader(shader);
    return { shader: null, diagnostics };
  }
  return { shader, diagnostics: [] };
}

async function digestShaders(): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const bytes = new TextEncoder().encode(`${LIQUID_GLASS_VERTEX_SHADER}\n${LIQUID_GLASS_FRAGMENT_SHADER}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}

export async function probeLiquidGlassRuntime(canvas: HTMLCanvasElement): Promise<RuntimeEvidence> {
  const startedAt = new Date();
  const evidence: RuntimeEvidence = { ...UNKNOWN_EVIDENCE, observedAt: startedAt.toISOString(), freshUntil: new Date(startedAt.getTime() + 60_000).toISOString(), shaderDigest: await digestShaders() };
  const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'low-power' });
  if (!gl) return { ...evidence, state: 'failed', diagnostics: ['WebGL2 context unavailable'] };

  evidence.webgl2Available = true;
  evidence.renderer = gl.getParameter(gl.RENDERER) as string;
  evidence.extensions = gl.getSupportedExtensions() ?? [];
  evidence.limits = {
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    maxViewportDims: (gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array)?.[0] ?? 0,
    maxCombinedTextureImageUnits: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) as number,
  };

  const vertex = compile(gl, gl.VERTEX_SHADER, LIQUID_GLASS_VERTEX_SHADER);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, LIQUID_GLASS_FRAGMENT_SHADER);
  evidence.shaderCompile = vertex.shader && fragment.shader ? 'passed' : 'failed';
  evidence.diagnostics = [...vertex.diagnostics, ...fragment.diagnostics];
  if (!vertex.shader || !fragment.shader) return { ...evidence, state: 'failed' };

  const program = gl.createProgram();
  if (!program) return { ...evidence, state: 'failed', diagnostics: [...evidence.diagnostics, 'program allocation failed'] };
  gl.attachShader(program, vertex.shader);
  gl.attachShader(program, fragment.shader);
  gl.linkProgram(program);
  evidence.programLink = gl.getProgramParameter(program, gl.LINK_STATUS) ? 'passed' : 'failed';
  if (evidence.programLink === 'failed') evidence.diagnostics = [...evidence.diagnostics, gl.getProgramInfoLog(program) || 'program link failed'];
  gl.deleteShader(vertex.shader);
  gl.deleteShader(fragment.shader);
  gl.deleteProgram(program);
  return { ...evidence, state: evidence.programLink === 'passed' ? 'verified' : 'failed' };
}

export function unknownRuntimeEvidence(): RuntimeEvidence {
  return { ...UNKNOWN_EVIDENCE, extensions: [], limits: {}, diagnostics: [] };
}

/** Record one WebGL context-loss transition and fail the current evidence. */
export function recordContextLost(evidence: RuntimeEvidence): RuntimeEvidence {
  return {
    ...evidence,
    state: 'failed',
    contextEvents: [...evidence.contextEvents, 'lost'],
    diagnostics: [...evidence.diagnostics, 'WebGL context lost'],
  };
}

/** Record one WebGL context-restored transition before the runtime is probed again. */
export function recordContextRestored(evidence: RuntimeEvidence): RuntimeEvidence {
  return {
    ...evidence,
    state: 'unknown',
    contextEvents: [...evidence.contextEvents, 'restored'],
    diagnostics: [...evidence.diagnostics, CONTEXT_RESTORED_NOTE],
  };
}

/** Overlay a fresh runtime probe without appending duplicate context events. */
export function applyRestoredProbe(evidence: RuntimeEvidence, probe: RuntimeEvidence): RuntimeEvidence {
  return {
    ...probe,
    contextEvents: [...evidence.contextEvents],
    diagnostics: [...probe.diagnostics, CONTEXT_RESTORED_NOTE],
  };
}
