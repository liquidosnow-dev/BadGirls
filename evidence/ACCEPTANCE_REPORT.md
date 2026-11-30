# LiquidOS WebGL Runtime Verification — Local Acceptance Report

**Status:** operationally verified for the tested desktop Chromium sandbox path; not a production designation.

**Repository:** `liquidosnow-dev/BadGirls`  
**Execution/source commit displayed by the runtime:** `503aa4c01ed0cf0d59f23ab6d78bfffd11d0ce6d`  
**Package baseline commit:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`  
**Working-tree policy:** this report is from the isolated committed repair branch; it is not yet pushed or a production designation. No deployment, credential, or external-service change was made.

## Implemented surface

The application now exposes a `Material Lab` workspace tab and mounts an actual `HTMLCanvasElement`. The laboratory creates a genuine WebGL2 context, compiles and links the committed GLSL ES 3.00 vertex and fragment shaders, uploads an explicitly generated local scene texture, starts the existing renderer, and reports runtime evidence in the UI.

The live controls update renderer options for IOR, thickness, roughness, dispersion, specular, and pointer response. Pointer movement is forwarded to the renderer. The renderer supports the existing optical parameters and live `updateOptions` updates without introducing remote shader loading, telemetry, or new dependencies.

The runtime evidence model records permission scope, timestamps and freshness, browser user agent, WebGL availability, renderer string, extensions, capability limits, shader/link results, diagnostics, frame time, context-event history, source commit, and shader digest. Missing measurements default to `unknown` or `null` rather than success. A focused regression test protects that fail-closed default.

## Reproduction

```bash
cd /tmp/BadGirls-wave3-repair
bun install --frozen-lockfile
bun run lint
bun run build
bun run test
bun run test:parity
bun run test:chaos
bun run dev
```

Open:

```text
http://127.0.0.1:3001/
```

The browser evidence was collected in the Manus sandbox Chromium browser against the live local server, not from a static screenshot.

## Results

| Check | Result |
|---|---:|
| TypeScript lint | PASS |
| Production build | PASS |
| Unit tests | 33 passed, 0 failed |
| Cross-runtime parity | PASS |
| Python hardening | PASS |
| Chaos suite | 8/8 passed |
| WebGL2 context | Available |
| Shader compilation | Passed |
| Program linking | Passed |
| Actual canvas render | Observed |
| Scene texture | Explicitly generated and uploaded |
| Live IOR control | `1.18` → `2.1`, displayed value updated |
| Pointer event | Dispatched to live canvas |
| Frame-time telemetry | Observed: `67.2 ms` in the repaired-branch interaction capture |

## Browser evidence

The final browser route reported:

- Canvas present at `536 × 334`.
- WebGL2 available.
- Renderer string: `WebKit WebGL`.
- Shader: `passed`.
- Link: `passed`.
- State: `Active runtime evidence`.
- Source commit: `503aa4c01ed0` (UI truncation of the full execution commit above).
- Six material range controls present.
- No runtime diagnostics.

The rendered capture is [material-lab-wave3-repair.webp](./material-lab-wave3-repair.webp). The console interaction record is [browser-console-wave3-repair.txt](./browser-console-wave3-repair.txt). The machine-readable record is [runtime-evidence.json](./runtime-evidence.json).

![Live Chromium Material Laboratory capture](./material-lab-wave3-repair.webp)

## Provenance and cryptographic boundary

The shader source digest was computed independently from `src/design-system/liquid-glass/shaders.ts` using SHA-256:

```text
7d6fe3cf4ff9066e0602e0029384a38b2fbef73b36f7ad36d9513e817e2c52f2
```

This is a reproducibility digest, not a signed repository attestation. The runtime source commit is displayed for traceability; no cryptographic production claim is made from the UI alone.

## Explicit limitations and unresolved gaps

- Evidence covers desktop Chromium in the sandbox only. It does not establish physical mobile GPU behavior or Firefox, Safari, Android, iOS, or WebKit-device compatibility.
- No context-loss or context-restoration event was induced during this run. The implementation records those events and fails closed on loss, but resilience remains an unexecuted runtime scenario here.
- The reported `WebKit WebGL` renderer string is an environment observation, not a hardware identity claim.
- The test suite does not use `glslangValidator` or Playwright; shader execution evidence comes from the live browser path.
- The repair is committed at `503aa4c`, but this evidence update has not yet been pushed. The prior record bound to `4c2b42d` is superseded by this report; no GitHub push or publication is claimed here.
- The reusable `LIQUIDOS_WEBGL_RUNTIME_VERIFICATION` Agent Skill has not yet been packaged; packaging should follow a separate audit of this workflow.
- Recurring quality-control automation has not been designed or enabled.

## Current changed-artifact inventory

- `src/App.tsx` — mounts the Material Lab tab.
- `src/components/TopBar.tsx` — adds the `material-lab` workspace tab.
- `src/components/LiquidGlassLabView.tsx` — live canvas, controls, telemetry, evidence state, and resilience handlers.
- `src/design-system/liquid-glass/LiquidGlassRenderer.ts` — live option updates.
- `src/design-system/liquid-glass/runtimeEvidence.ts` — browser probe and evidence model.
- `src/tests/runtimeEvidence.test.ts` — fail-closed unknown-state regression test.
- `evidence/runtime-evidence.json` — machine-readable browser record.
- `evidence/material-lab-wave3-repair.webp` — fresh repaired-branch rendered browser capture.
- `evidence/browser-console-wave3-repair.txt` — fresh repaired-branch interaction-console record.

No remote shader, telemetry service, credential, or external API was introduced.
