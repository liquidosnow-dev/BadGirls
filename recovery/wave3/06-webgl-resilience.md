# Wave 3 Audit — WebGL Resilience

- **Workstream:** `06-webgl-resilience`
- **Repository:** `/tmp/BadGirls-independent`
- **Requested baseline / HEAD observed:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`
- **Audit mode:** read-only; no source, commit, push, deploy, credential, or attachment changes
- **Report classification:** partial, evidence-backed audit; resilience acceptance is not complete

## Executive result

**Status: FAIL.** The Material Laboratory and WebGL2 renderer are implemented and locally typecheck/build/unit-test clean, and the retained browser record supports a prior desktop Chromium WebGL2 render. However, the resilience contract is not met: `webglcontextlost` is recorded and the UI is moved to a failed state, but `webglcontextrestored` only marks evidence unknown and tells the user to rerun. The renderer retains one immutable WebGL context and immutable program/VAO/buffer/texture handles, with no resource reconstruction or scene re-upload path. No controlled context loss/restoration was induced in this audit, and no browser/device resilience harness exists in the configured CI.

The implementation therefore demonstrates **loss detection and fail-closed presentation behavior**, not successful restoration or state-preserving recovery.

## Evidence vocabulary used

- **Verified-local:** directly established from current checkout inspection or a command run during this audit.
- **Claim-only / retained evidence:** stated by existing reports or artifacts, not freshly reproduced against this audit baseline.
- **Configured-not-run:** present in source/configuration but not executed here.
- **Blocked:** could not be run because the required browser/device/service/tool was not available through this audit execution path.
- **Simulated:** an explicit test double or injected event path; none was found/run for WebGL resilience.
- **Unknown / not run:** no reliable evidence either way.

## Baseline and repository integrity

### Verified-local

- `git rev-parse HEAD` returned `10d08ce92c4245a2f5a4971f3100f8d68086e42f`.
- `git show -s --format='%H%n%ci%n%s' HEAD` identified the commit as `feat(liquid-glass): ship evidence-backed material laboratory`.
- `git status --short --branch` reported `## main...origin/main` plus pre-existing untracked `__pycache__/`, `tests/__pycache__/`, and `recovery/wave3/`. These were preserved and not treated as source changes.
- The current source-file hashes are:
  - `src/components/LiquidGlassLabView.tsx`: `cb9fec6ceafe49fedc3b72496bb70b610e55950449c4cd4b900a05485f112269`
  - `src/design-system/liquid-glass/LiquidGlassRenderer.ts`: `88a809b20c191b667dda9ff52ee6a613f3836bff04929e74d2eaa66da0f397a8`
  - `src/design-system/liquid-glass/runtimeEvidence.ts`: `42ee204cc0a5a211fe854e64dd8a0ec67b481d2536ee2a0e4dd6f7b7849e24a6`
  - `src/design-system/liquid-glass/shaders.ts`: `7d6fe3cf4ff9066e0602e0029384a38b2fbef73b36f7ad36d9513e817e2c52f2`

The same first three source hashes were returned by `git show HEAD:<path> | sha256sum`, establishing that the inspected implementation is present at the requested HEAD. The shader digest in the retained runtime record also matches the current `shaders.ts` file hash.

### Provenance discrepancy

`evidence/runtime-evidence.json` and `evidence/ACCEPTANCE_REPORT.md` identify their browser run as source commit `4c2b42dffaf915479208077cc4db29e99831e676`, not the requested baseline `10d08ce92c4245a2f5a4971f3100f8d68086e42f`. The retained record is therefore **claim-only/retained evidence for this audit**, not a fresh runtime result attributable to the requested commit. The matching source/shader hashes make it useful corroboration, but do not remove the commit-provenance discrepancy.

## Implementation inspection

### Material Laboratory — verified-local

`src/components/LiquidGlassLabView.tsx`:

- Creates a local generated scene canvas (`makeScene`, lines 11–36), so the renderer receives an explicit scene texture rather than capturing DOM.
- Probes WebGL2 using `probeLiquidGlassRuntime` before constructing the renderer (lines 60–66).
- Constructs `LiquidGlassRenderer`, uploads the scene, starts animation, and measures requestAnimationFrame deltas (lines 66–77).
- Forwards pointer movement into `renderer.setPointer` (lines 83–86).
- Registers `webglcontextlost` and calls `preventDefault`, records `lost`, appends a diagnostic, changes state to `failed`, and sets `rendering` false (lines 87–91).
- Registers `webglcontextrestored`, records `restored`, changes state to `unknown`, appends “rerun required,” and sets `rendering` false (lines 92–95).
- Cleans up animation, listeners, and renderer on unmount (lines 100–107).
- Exposes six range controls for IOR, thickness, roughness, dispersion, specular, and pointer response (lines 161–172); React state remains in `options` across the event handlers.
- Provides semantic labels for the canvas and controls, an `aria-live="polite"` evidence card, textual status labels, diagnostic text, and a keyboard-operable button (lines 128, 135, 142–155). This is source evidence only; no screen-reader/keyboard browser run was performed.

### Renderer — verified-local

`src/design-system/liquid-glass/LiquidGlassRenderer.ts`:

- Obtains WebGL2 and throws a clear unavailable error if no context exists (lines 74–80).
- Compiles/links bundled shaders, allocates one program, VAO, buffer, and texture, configures vertex attributes and texture parameters (lines 30–53 and 81–109).
- Uploads the supplied scene with `texImage2D` and sets `sceneReady` (lines 112–121).
- Preserves material options and pointer values in JavaScript fields and applies them during draws (lines 62–72 and 123–181).
- Caps device pixel ratio at the default `maxDevicePixelRatio` of 1.5 and resizes the drawing buffer (lines 139–147; defaults lines 19–24).
- Supports explicit `start`, `stop`, `setVisible`, and `dispose`; dispose cancels RAF and deletes texture, buffer, VAO, and program (lines 149–189).

### Runtime evidence model — verified-local

`src/design-system/liquid-glass/runtimeEvidence.ts`:

- Defaults to `state: 'unknown'`, unavailable WebGL2, unknown compile/link, null renderer/frame time/timestamps, and empty extensions/limits (lines 24–41).
- Probes WebGL2, renderer string, extensions, selected limits, shader compilation, program linking, diagnostics, and a 60-second freshness boundary (lines 63–95).
- The dedicated regression test `src/tests/runtimeEvidence.test.ts` verifies the fail-closed unknown defaults (lines 5–17).

## Resilience findings and defects

### Context loss detection — verified-local, but runtime event not run

The component has both event listeners and prevents the default loss behavior. On loss it stops presenting the active canvas (`rendering=false`) and records a failed state. This is a real implementation path, not merely a documentation claim. No induced event was observed in the retained evidence (`contextEvents: []`) and no event was induced during this audit.

### Resource reconstruction — **defect, verified-local absence**

The renderer stores `gl`, `program`, `vao`, `buffer`, and `texture` as `private readonly` fields (`LiquidGlassRenderer.ts:57–61`). They are allocated only in the constructor (`:74–109`). There is no method that:

- reacquires a context after restoration;
- recreates the program, VAO, buffer, or texture;
- rebinds attributes/uniform locations after a restore;
- reuploads the retained scene source; or
- restarts rendering after successful restoration.

The `webglcontextrestored` handler explicitly sets the UI to unknown and says “rerun required” (`LiquidGlassLabView.ts:92–95`). The only rerun action is `window.location.reload()` (`:118`), which is a full-page recovery, not renderer resource reconstruction or state-preserving restoration. **Required fix:** retain enough source/options/state and add a tested reconstruction path, or intentionally make the enhancement permanently CSS-only after loss while retaining semantic interaction.

### Scene texture preservation — **defect / not implemented**

`setScene` uploads the source once (`LiquidGlassRenderer.ts:112–121`) but the renderer does not retain the source in a field. After context loss, the GPU texture is invalidated and there is no source reference or restoration upload method. The local `scene` variable remains in the React effect closure, but no restoration callback uses it. This makes scene texture re-upload impossible without reconstructing the component/page.

### Material and pointer state preservation — **partially implemented, restoration not implemented**

Current-session state is held in React `options` and renderer fields `options`, `pointerX`, and `pointerY`; ordinary control and pointer updates are implemented. But the restored context cannot consume these fields because no renderer reconstruction occurs. A full reload also resets the React controls to `DEFAULT_OPTIONS` and pointer state to the center. Thus state preservation is **verified for ordinary live updates only; not implemented for context restoration**.

### Fallback behavior — partially verified-local; context-loss fallback is not demonstrated

- `LiquidGlassRenderer` throws an explicit WebGL-unavailable error recommending CSS fallback (`:79`).
- `src/styles/liquid-glass.css` provides opaque baseline fills, backdrop-filter progressive enhancement, focus rings, and reduced-transparency/high-contrast solid fallback (`:32–49`, `:91–93`, `:116–121`). The file also disables animation under reduced motion.
- The Material Lab overlays “Waiting for runtime evidence” while `rendering` is false (`LiquidGlassLabView.tsx:136`), and retains textual evidence diagnostics.

However, the context-loss handler does not explicitly toggle a CSS-only class or remove/hide the canvas; it only changes React evidence/rendering state. The source has a CSS fallback layer, but no executed browser evidence proves that the fallback remains visually coherent or fully usable during actual context loss. This is **implemented in principle, not runtime verified**.

### Accessibility — source evidence verified-local; runtime accessibility tests not run

Source provides a canvas `aria-label`, labeled range inputs, a named rerun button, `aria-live="polite"` evidence, text status/diagnostics, and focus-visible styling in `src/styles/liquid-glass.css`. Reduced-motion and reduced-transparency/high-contrast CSS media queries are present. No `matchMedia` handling is present in the renderer/lab, so reduced motion does not prevent the lab from passing `animate: true` to the renderer; only CSS animations/transitions are suppressed. The implementation also has no explicit browser test for keyboard focus, screen-reader output, contrast, reduced-motion, reduced-transparency, or fallback semantics. These are **verified-local source facts but unverified runtime behavior**.

### Visibility and lifecycle performance — partial / defect

`LiquidGlassRenderer` exposes `setVisible`, `start`, and `stop`, but `LiquidGlassLabView` never calls `setVisible`, and `git grep` found no `visibilitychange` or `IntersectionObserver` integration. The lab runs a continuous RAF loop whenever the renderer starts. Unmount cleanup is present, but page-hidden/out-of-viewport pause/resume is not wired. This fails the architecture requirements for pausing when hidden/outside viewport.

### Browser measurement — retained evidence claim-only for this baseline

`evidence/runtime-evidence.json` records a Chromium sandbox run with WebGL2 available, renderer `WebKit WebGL`, shader/link passed, canvas `536×334`, generated scene texture, observed frame time `50.4 ms`, six sliders, IOR `1.18 → 1.9`, and pointer dispatch. `evidence/browser-console-interaction.txt` records `webgl2: true`, shader/link passed, six sliders, and pointer dispatch. `evidence/ACCEPTANCE_REPORT.md` repeats these values and explicitly says no context loss/restoration was induced.

Because the record names commit `4c2b42dffaf915479208077cc4db29e99831e676` while this audit baseline is `10d08ce92c4245a2f5a4971f3100f8d68086e42f`, these are **retained claim-only/ historical browser evidence**, not fresh local verification for this baseline. The empty `contextEvents` array is positive evidence that no loss/restoration occurred in that capture, not evidence of resilience.

No browser MCP/runtime session was available in this worker to reproduce the live route or induce `WEBGL_lose_context`; therefore fresh browser measurement is **blocked/not run** in this audit. This does not invalidate the retained record; it limits its provenance and scope.

## Tests and commands

### Run during this audit — verified-local

| Command | Exit | Result |
|---|---:|---|
| `git status --short --branch` | 0 | Baseline branch plus pre-existing untracked cache/recovery paths; preserved. |
| `git rev-parse HEAD` | 0 | Requested HEAD `10d08ce92c4245a2f5a4971f3100f8d68086e42f`. |
| `npm run lint` | 0 | TypeScript `tsc --noEmit` passed. |
| `npm run build` | 0 | Vite production build passed; emitted a non-fatal Vite `__dirname`/native config warning. |
| `npm run test` | 0 | 33 tests passed, 0 failed, including runtime unknown-state regression. |
| `npm run test:parity` | 0 | Parity/crypto and Python hardening checks passed. |
| `npm run test:chaos` | 0 | 8/8 unrelated domain/crypto/storage chaos scenarios passed. |
| `sha256sum` on renderer/lab/runtimeEvidence/shaders/evidence files | 0 | Hashes captured above; shader hash agrees with retained evidence digest. |
| `git show HEAD:<path> \| sha256sum` for key source/evidence files | 0 | Key implementation hashes match current files at HEAD. |
| focused `git grep` for context/fallback/accessibility/visibility symbols | 0 | Found listeners/CSS; no restoration, visibility, IntersectionObserver, or matchMedia implementation. |

### Configured-not-run / absent coverage

- `.github/workflows/ci.yml` configures TypeScript/build/unit/parity/chaos jobs only. It has no WebGL browser, Playwright, accessibility, context-loss, or device-GPU job.
- `package.json` configures `lint`, `build`, `test`, parity, chaos, and aggregate `ci`; none induces context loss.
- `src/tests/runtimeEvidence.test.ts` covers only unknown defaults; it does not instantiate a WebGL renderer or simulate context events.
- The architecture document requires compile-failure, context-loss/restoration, resize, visibility, CSS-only, and accessibility validation (`docs/design/LiquidOS_LIQUID_GLASS_SHADER_ARCHITECTURE.md:213–245`), but no corresponding executable suite is present.

## Defect list / release impact

1. **High — no resource reconstruction after context restore.** The handler marks unknown and requires reload; program/VAO/buffer/texture/uniforms are not rebuilt.
2. **High — scene source is not retained for texture re-upload.** Restoration cannot recover the rendered scene without page/component recreation.
3. **High — no induced context-loss/restoration test.** The critical resilience path is not executed or simulated; retained evidence has `contextEvents: []`.
4. **Medium — context-loss CSS fallback is not explicitly activated/tested.** CSS styles exist, but the actual loss transition is not browser-verified.
5. **Medium — hidden/out-of-viewport pause is not wired.** `setVisible` exists but is unused; no visibility or intersection observer path.
6. **Medium — accessibility preferences are CSS-only.** The lab still requests animated rendering under reduced motion, and there is no runtime accessibility lane.
7. **Medium — retained browser evidence has source-commit mismatch.** It cannot be treated as a fresh pass for requested HEAD without rerunning and rebinding the record.
8. **Low — frame-time measurement is RAF interval telemetry, not GPU time.** The retained `50.4 ms` observation is useful browser timing but does not establish the architecture’s `<=2 ms GPU` target or a 120fps claim.

## Final disposition

The baseline contains a functioning WebGL2 enhancement path with fail-closed measurement defaults, explicit scene upload, controls, pointer input, cleanup, and CSS/accessibility source affordances. Local static/build/unit evidence is strong for those portions. The requested resilience scope is **not accepted** because restoration and resource reconstruction are absent and the critical browser scenario was not induced. Treat context-loss handling as **implemented detection + fallback intent, not verified recovery**. A release-ready follow-up requires a real browser harness (or an explicitly documented simulation with resource assertions), resource reconstruction and scene re-upload, state-preservation checks, fallback accessibility checks, visibility pause checks, and fresh evidence bound to `10d08ce92c4245a2f5a4971f3100f8d68086e42f`.
