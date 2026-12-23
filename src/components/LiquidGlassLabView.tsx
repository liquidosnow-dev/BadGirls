import { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Gauge, RefreshCw, ShieldQuestion, SlidersHorizontal } from 'lucide-react';
import { LiquidGlassRenderer, type LiquidGlassOptions } from '../design-system/liquid-glass/LiquidGlassRenderer';
import {
  applyRestoredProbe,
  probeLiquidGlassRuntime,
  recordContextLost,
  recordContextRestored,
  unknownRuntimeEvidence,
  type RuntimeEvidence,
} from '../design-system/liquid-glass/runtimeEvidence';

type NumericKey = 'ior' | 'thickness' | 'roughness' | 'dispersion' | 'specular' | 'pointerStrength';
const DEFAULT_OPTIONS: Required<Pick<LiquidGlassOptions, NumericKey>> = {
  ior: 1.18, thickness: 0.055, roughness: 0.16, dispersion: 0.0025, specular: 0.8, pointerStrength: 0.012,
};

function makeScene(): HTMLCanvasElement {
  const scene = document.createElement('canvas');
  scene.width = 960;
  scene.height = 600;
  const ctx = scene.getContext('2d');
  if (!ctx) return scene;
  const gradient = ctx.createLinearGradient(0, 0, scene.width, scene.height);
  gradient.addColorStop(0, '#07111e');
  gradient.addColorStop(0.42, '#143d50');
  gradient.addColorStop(0.68, '#08251f');
  gradient.addColorStop(1, '#050910');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, scene.width, scene.height);
  for (let i = 0; i < 14; i += 1) {
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(84,231,255,.5)' : 'rgba(66,230,164,.22)';
    ctx.lineWidth = i % 3 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(0, 55 + i * 43);
    ctx.lineTo(scene.width, 18 + i * 32);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,42,109,.72)';
  ctx.fillRect(690, 160, 110, 74);
  ctx.fillStyle = 'rgba(84,231,255,.35)';
  ctx.fillRect(140, 330, 220, 88);
  return scene;
}

function stateTone(evidence: RuntimeEvidence): { label: string; className: string; icon: typeof CheckCircle2 } {
  if (evidence.state === 'verified') return { label: 'Verified runtime evidence', className: 'text-emerald-300', icon: CheckCircle2 };
  if (evidence.state === 'active') return { label: 'Active runtime evidence', className: 'text-cyan-200', icon: Activity };
  if (evidence.state === 'failed') return { label: 'Runtime verification failed', className: 'text-rose-300', icon: AlertTriangle };
  return { label: 'Unknown runtime evidence', className: 'text-slate-300', icon: ShieldQuestion };
}

export function LiquidGlassLabView() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<LiquidGlassRenderer | null>(null);
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const [evidence, setEvidence] = useState<RuntimeEvidence>(unknownRuntimeEvidence);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let frameStart = performance.now();
    let frameHandle = 0;
    let measuring = false;
    const scene = makeScene();
    const stopMeasuring = () => {
      measuring = false;
      if (frameHandle) {
        cancelAnimationFrame(frameHandle);
        frameHandle = 0;
      }
    };
    const startMeasuring = () => {
      if (measuring || disposed) return;
      measuring = true;
      frameStart = performance.now();
      const measure = (now: number) => {
        if (disposed || !measuring) return;
        const delta = now - frameStart;
        frameStart = now;
        setEvidence((current) => ({ ...current, frameTimeMs: Number(delta.toFixed(2)), state: 'active' }));
        frameHandle = requestAnimationFrame(measure);
      };
      frameHandle = requestAnimationFrame(measure);
    };
    const run = async () => {
      const probe = await probeLiquidGlassRuntime(canvas);
      if (disposed) return;
      setEvidence(probe);
      if (probe.state !== 'verified') return;
      try {
        const renderer = new LiquidGlassRenderer(canvas, { ...options, animate: true });
        rendererRef.current = renderer;
        renderer.setScene(scene);
        renderer.start();
        setRendering(true);
        startMeasuring();
      } catch (error) {
        setEvidence((current) => ({ ...current, state: 'failed', diagnostics: [...current.diagnostics, error instanceof Error ? error.message : String(error)] }));
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      const renderer = rendererRef.current;
      if (renderer) renderer.setPointer(event.clientX, event.clientY, canvas.getBoundingClientRect());
    };
    const onContextLost = (event: Event) => {
      event.preventDefault();
      rendererRef.current?.stop();
      stopMeasuring();
      setEvidence((current) => recordContextLost(current));
      setRendering(false);
    };
    const onContextRestored = () => {
      const renderer = rendererRef.current;
      setEvidence((current) => recordContextRestored(current));
      try {
        renderer?.restoreContext();
        setRendering(Boolean(renderer));
        void probeLiquidGlassRuntime(canvas)
          .then((probe) => {
            if (disposed) return;
            setEvidence((current) => applyRestoredProbe(current, probe));
            const verified = probe.state === 'verified' && Boolean(renderer);
            setRendering(verified);
            if (verified) {
              renderer?.start();
              startMeasuring();
            }
          })
          .catch((error: unknown) => {
            if (disposed) return;
            setEvidence((current) => ({ ...current, state: 'failed', diagnostics: [...current.diagnostics, error instanceof Error ? error.message : String(error)] }));
            setRendering(false);
          });
      } catch (error) {
        setEvidence((current) => ({ ...current, state: 'failed', diagnostics: [...current.diagnostics, error instanceof Error ? error.message : String(error)] }));
        setRendering(false);
      }
    };
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    void run();
    return () => {
      disposed = true;
      stopMeasuring();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.updateOptions(options);
  }, [options]);

  const tone = stateTone(evidence);
  const ToneIcon = tone.icon;
  const update = (key: NumericKey, value: number) => setOptions((current) => ({ ...current, [key]: value }));
  const rerun = () => window.location.reload();

  return (
    <section className="los-liquid-theme min-h-[calc(100vh-8rem)] rounded-3xl p-4 sm:p-6 text-slate-100 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">LiquidOS Material Laboratory</p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight">Live shader surface, bounded by evidence</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-300">This surface uses the committed WebGL2 shader and an explicitly supplied scene texture. It is not a screenshot or a simulated preview.</p>
        </div>
        <button type="button" onClick={rerun} className="los-glass los-glass--control inline-flex items-center gap-2 px-3 py-2 text-sm" aria-label="Rerun WebGL2 runtime probe"><RefreshCw className="h-4 w-4" /> Rerun probe</button>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,.8fr)]">
        <div className="los-glass los-glass--panel p-3 sm:p-4">
          <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-cyan-200/20 bg-slate-950">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_15%,rgba(84,231,255,.2),transparent_42%),linear-gradient(135deg,#06101d,#0a1a27_50%,#05110f)]" />
            <canvas ref={canvasRef} className="los-glass-enhancement relative z-10 h-full w-full" aria-label="Live WebGL2 Liquid Glass material render" />
            {!rendering && <div className="absolute inset-0 z-20 grid place-items-center text-center text-sm text-slate-300"><div><ShieldQuestion className="mx-auto mb-2 h-7 w-7" /><p>Waiting for runtime evidence</p></div></div>}
          </div>
          <p className="mt-3 text-xs text-slate-400">Pointer movement updates the actual renderer uniform. Every control below updates the actual shader, not a proxy preview.</p>
        </div>

        <aside className="space-y-4">
          <div className="los-glass los-glass--card p-4" aria-live="polite">
            <div className="flex items-center justify-between gap-3">
              <div className={`flex items-center gap-2 text-sm font-semibold ${tone.className}`}><ToneIcon className="h-4 w-4" /> {tone.label}</div>
              <Activity className="h-4 w-4 text-cyan-300" />
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div><dt className="text-slate-400">WebGL2</dt><dd>{evidence.webgl2Available ? 'available' : 'unknown'}</dd></div>
              <div><dt className="text-slate-400">Shader</dt><dd>{evidence.shaderCompile}</dd></div>
              <div><dt className="text-slate-400">Link</dt><dd>{evidence.programLink}</dd></div>
              <div><dt className="text-slate-400">Frame</dt><dd>{evidence.frameTimeMs == null ? '—' : `${evidence.frameTimeMs} ms`}</dd></div>
              <div className="col-span-2"><dt className="text-slate-400">Renderer</dt><dd className="truncate" title={evidence.renderer ?? undefined}>{evidence.renderer ?? 'unknown'}</dd></div>
              <div className="col-span-2"><dt className="text-slate-400">Source commit</dt><dd className="font-mono text-[11px]">{evidence.sourceCommit.slice(0, 12)}</dd></div>
            </dl>
            {evidence.diagnostics.length > 0 && <div className="mt-3 rounded-lg border border-rose-300/25 bg-rose-950/30 p-2 text-xs text-rose-200">{evidence.diagnostics.join(' · ')}</div>}
          </div>

          <div className="los-glass los-glass--card p-4">
            <div className="flex items-center gap-2 text-sm font-semibold"><SlidersHorizontal className="h-4 w-4 text-cyan-300" /> Material parameters</div>
            <div className="mt-4 space-y-3">
              {([
                ['ior', 'IOR', 1.01, 2.2, 0.01],
                ['thickness', 'Thickness', 0, 0.15, 0.001],
                ['roughness', 'Roughness', 0, 1, 0.01],
                ['dispersion', 'Dispersion', 0, 0.02, 0.0005],
                ['specular', 'Specular', 0, 2, 0.01],
                ['pointerStrength', 'Pointer response', 0, 0.2, 0.001],
              ] as [NumericKey, string, number, number, number][]).map(([key, label, min, max, step]) => (
                <label key={key} className="block text-xs text-slate-300">
                  <span className="flex justify-between"><span>{label}</span><span className="font-mono text-cyan-200">{options[key]}</span></span>
                  <input className="mt-1 w-full accent-cyan-300" type="range" min={min} max={max} step={step} value={options[key]} onChange={(event) => update(key, Number(event.target.value))} />
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400"><Gauge className="h-4 w-4" /> Permission: local browser canvas · freshness window: 60s · no remote telemetry</div>
        </aside>
      </div>
    </section>
  );
}
