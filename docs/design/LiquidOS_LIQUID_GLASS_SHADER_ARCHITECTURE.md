# LiquidOS 3D Liquid Glass — CSS/WebGL2 Architecture Specification

**Document ID:** LOS-UI-LG-001  
**Version:** 1.0.0  
**Status:** Implemented foundation / integration pending  
**Target:** React + TypeScript + CSS + WebGL2  
**Core invariant:** Evidence determines semantic UI state; rendering only expresses that state.

## 1. Purpose and scope

Define a reusable, progressive-enhancement architecture for LiquidOS's 3D Liquid Glass interface: translucent surfaces, physically motivated refraction, Fresnel edge response, specular highlights, subtle chromatic dispersion, layered depth, and motion that communicates interaction without fabricating system status.

This specification covers CSS design tokens and a non-WebGL fallback; a WebGL2 full-screen quad renderer for rounded glass panels; a fragment shader sampling a caller-supplied scene texture; lifecycle, performance, accessibility, security, and validation requirements; and evidence-to-UI isomorphism.

This is a rendering foundation, not a claim that the existing application has adopted the design system or that every browser/device supports the enhanced path.

## 2. Non-goals

- The shader does not verify signatures, attestations, Merkle proofs, agent execution, or model inference.
- The renderer does not capture arbitrary DOM content. WebGL cannot directly sample browser DOM as a texture. The host must supply a scene texture produced by an explicit rendering/compositing pipeline.
- No shader output may be used as proof of system health, trust, security, or completion.
- No external runtime, CDN, analytics, or network asset is required.
- This foundation does not replace semantic HTML, keyboard navigation, screen-reader labels, or high-contrast modes.

## 3. Layered architecture

    Application / Evidence Domain
      └─ EvidenceViewModel (typed, source-backed state)
           └─ Semantic UI (HTML, labels, accessible controls)
                ├─ CSS Glass Layer (always available)
                │    ├─ tokens / theme / borders / shadows / blur
                │    └─ reduced-transparency and reduced-motion fallbacks
                └─ WebGL2 Enhancement Layer (optional)
                     ├─ caller-provided scene texture
                     ├─ quad geometry + uniforms
                     ├─ vertex shader
                     └─ fragment shader
                          ├─ rounded-rectangle distance field
                          ├─ approximate surface normal
                          ├─ Snell-inspired UV displacement
                          ├─ RGB dispersion
                          ├─ Fresnel edge response
                          └─ tint / specular / alpha composition

**Separation rule:** Domain state flows downward into semantic components and presentation tokens. The renderer may consume visual parameters, but it must never write back to domain state or infer verification from pixels.

## 4. CSS design system

### 4.1 Token groups

- Color: obsidian base, midnight blue planes, cyan optical edge, emerald verified accent, amber stale/pending accent, crimson failure accent.
- Material: tint opacity, backdrop blur, saturation, border luminance, specular intensity, shadow depth.
- Geometry: radius scale, border width, elevation, panel inset.
- Motion: duration, easing, pointer response, idle shimmer. Motion is optional and disabled/reduced under user preference.
- Accessibility: minimum contrast for text, opaque fallback, focus ring, status text independent of color.

Use semantic status colors only when the evidence model authorizes them. Cyan is a material/brand accent, not a trust state.

### 4.2 CSS fallback

The los-glass family must remain usable with WebGL disabled, unsupported, context-lost, or blocked. CSS uses backdrop-filter as progressive enhancement and a sufficiently opaque base color as baseline. Do not require backdrop-filter for legibility.

### 4.3 Surface hierarchy

- los-glass--panel: large structural panel; high radius and restrained blur.
- los-glass--card: content card; medium radius and shadow.
- los-glass--control: input/control; lower blur, stronger border.
- los-glass--hud: compact telemetry overlay; monospace values and explicit labels.
- los-glass__content: semantic content plane, always above visual layers.

Decorative pseudo-elements must be pointer-events: none, aria-hidden, and must not cover focus outlines.

## 5. WebGL2 material model

### 5.1 Inputs

| Uniform | Meaning | Range / units |
|---|---|---|
| u_scene | Pre-rendered background/scene texture | sampler2D |
| u_resolution | Drawing-buffer dimensions | physical pixels |
| u_time | Monotonic elapsed time | seconds |
| u_pointer | Normalized pointer position | 0..1 |
| u_radius | Rounded panel corner radius | normalized min dimension |
| u_thickness | Optical thickness control | normalized, clamped |
| u_ior | Effective index of refraction | 1.0..1.5 |
| u_roughness | Blur/roughness approximation | 0..1 |
| u_dispersion | RGB channel separation | 0..0.02 UV |
| u_tint | Linear RGB tint | 0..1 |
| u_edgeColor | Linear RGB edge tint | 0..1 |
| u_opacity | Surface opacity | 0..1 |
| u_specular | Specular highlight gain | 0..2 |
| u_pointerStrength | Pointer parallax amount | 0..0.2 |

### 5.2 Optical approximation

This is a real-time screen-space approximation, not a physically complete ray tracer:

1. A rounded-rectangle signed distance field defines the panel and its edge.
2. The gradient of the distance field approximates a 2D surface normal.
3. Refraction displacement is proportional to normal, thickness, and (IOR - 1).
4. Red, green, and blue samples use slightly different offsets for restrained dispersion.
5. A Schlick-style Fresnel approximation increases edge reflectance at grazing angles.
6. Specular response combines a broad highlight and pointer-following glint.
7. Scene sample, tint, edge response, and alpha are composed into the glass output.

The scene texture must be rendered at sufficient resolution and in a documented color space. Roughness is only approximated by a small multi-sample blur. For physically grounded rough transmission, the host should supply a prefiltered scene texture or mip chain.

### 5.3 Coordinate conventions

- Quad positions are clip-space [-1, +1].
- UVs are normalized [0, 1].
- Scene texture orientation is normalized by the host at upload time.
- Uniform dimensions use drawing-buffer pixels, not CSS pixels.
- Device-pixel ratio is capped by the host to avoid unbounded GPU allocation.
- Colors are expected in linear space for optical math; convert sRGB assets at the texture boundary or document the texture format.

## 6. Evidence-to-UI isomorphism

The interface must preserve a one-to-one semantic relationship between authoritative application evidence and the visible state that represents it.

### 6.1 Required evidence view model

A status-bearing UI element must receive a typed view model containing:

- state: verified | active | stale | failed | unverified.
- label: human-readable status text.
- sourceRef: stable identifier for the evidence record or operation.
- observedAt: timestamp of the observation.
- freshUntil: optional freshness boundary.
- verificationMethod: named verifier or measurement method.
- evidenceDigest: optional digest of the evidence payload.
- reason: optional explanation for failure or uncertainty.

### 6.2 Rendering rules

| Domain evidence | Semantic UI | Visual treatment |
|---|---|---|
| Verifier passed and evidence reference exists | Verified | Emerald status marker + check icon + evidence reference |
| Operation is currently executing | In progress | Cyan activity indicator + elapsed time |
| Evidence freshness expired | Stale | Amber marker + last-observed timestamp |
| Verifier returned failure | Failed | Crimson marker + failure reason |
| No verifier/evidence available | Unverified | Neutral outline; never show a success check |
| Rendering enhancement unavailable | No change to domain status | CSS fallback; status text remains identical |

Color is supplementary. Every status is expressed in text and accessible semantics. A green glow alone never means verified.

### 6.3 Prohibited mappings

- A shader animation completing must not set a task to complete.
- A bright edge, shield glyph, or checkmark must not appear as a verified state without a successful verifier result and source reference.
- A successful HTTP response must not automatically mean cryptographic verification passed.
- A generated digest must not be represented as a signature.
- A cached state must not be presented as current without freshness metadata.
- Missing data must not silently default to success.

### 6.4 Auditability

For any status-bearing surface, a user must be able to inspect the evidence reference, observation time, verification method, and failure/uncertainty reason. The rendering layer must not alter, omit, or synthesize these fields.

## 7. Runtime and lifecycle

1. Render semantic HTML and CSS glass surface first.
2. Feature-detect WebGL2 and user accessibility preferences.
3. Create a renderer only when an explicit scene texture and enhancement permission are available.
4. Compile/link shaders and inspect compile/link logs.
5. Allocate a capped drawing buffer and texture.
6. Upload scene texture only when its source changes or the host explicitly requests a refresh.
7. Update pointer/time uniforms only while visible and motion is allowed.
8. Pause on document/page invisibility and when the component is outside the viewport.
9. On context loss, retain CSS fallback; restore only if the host explicitly supports and tests restoration.
10. On unmount, cancel animation frames, disconnect observers, delete GL resources, and release references.

### 7.1 Failure policy

WebGL failure is a presentation degradation, not an application failure. Do not block interaction or evidence inspection because a shader cannot compile. Never retry in a tight loop.

### 7.2 Resource policy

- Cap device pixel ratio (default maximum 1.5).
- Use one renderer per shared scene/context where possible.
- Avoid per-frame allocations.
- Avoid synchronous readbacks such as readPixels in the animation loop.
- Avoid unbounded texture dimensions.
- Use requestAnimationFrame; pause when not visible.
- Respect reduced-motion and reduced-transparency preferences.

## 8. Security and privacy

- Never place secrets, raw credentials, private keys, or sensitive user data in shader uniforms or textures.
- Treat scene texture sources as untrusted input; validate dimensions, origin, and lifecycle before upload.
- Do not load remote shader source or execute user-supplied GLSL.
- Compile only bundled, version-controlled shader source.
- Keep the renderer read-only with respect to application state.
- No analytics or telemetry is emitted by the rendering layer.
- Do not use the renderer as a covert screenshot/capture mechanism.

## 9. Performance targets

These are design targets to validate on supported devices, not claims of achieved performance.

| Metric | Target |
|---|---:|
| Enhancement frame budget | <= 2 ms GPU time on target desktop |
| Mobile frame budget | <= 4 ms GPU time on target mobile |
| Default DPR cap | 1.5 |
| Static panel | No continuous animation when idle |
| Reduced motion | No time-varying shader animation |
| Context loss | CSS fallback immediately available |
| Accessibility | Semantic content unaffected by GPU availability |

The shader uses one scene texture and one draw call per surface. If many surfaces are required, batch them into a shared atlas/renderer rather than creating many independent contexts.

## 10. Validation plan

### Shader correctness
- Compile and link on Chromium, Firefox, and WebKit WebGL2 implementations.
- Test transparent, dark, bright, and high-frequency scene textures.
- Verify UV orientation and edge clipping.
- Test corner radii from 0 to 0.25 normalized units.
- Clamp IOR, thickness, dispersion, opacity, and pointer inputs.

### Visual correctness
- Compare screenshots at DPR 1, 1.5, and 2.
- Inspect color fringing at text edges; reduce dispersion until text remains legible.
- Confirm edge response does not create a false security/status affordance.
- Confirm the CSS fallback is visually coherent.

### Accessibility
- Test prefers-reduced-motion and prefers-reduced-transparency.
- Test high-contrast mode.
- Keyboard focus remains visible above all decorative layers.
- Screen readers receive the semantic status label and evidence reference.

### Resilience
- Simulate shader compile failure.
- Simulate WebGL context loss/restoration.
- Resize repeatedly and verify no unbounded allocations.
- Hide/show the page and verify animation pauses/resumes.
- Run without a scene texture and confirm CSS-only operation.

### Evidence isomorphism
- Unit-test each evidence state to its semantic label and visual token.
- Verify that only the authoritative verifier can produce verified.
- Verify stale, failed, and unverified states cannot render a success check.
- Verify the UI displays source reference and observation time.
- Verify renderer failure does not change the evidence state.

## 11. Implementation map

- src/styles/liquid-glass.css: CSS tokens, fallback surfaces, state tokens, accessibility fallbacks.
- src/design-system/liquid-glass/shaders.ts: bundled WebGL2 vertex and fragment shaders.
- src/design-system/liquid-glass/LiquidGlassRenderer.ts: renderer lifecycle, resource management, uniforms, and scene texture upload.
- src/design-system/liquid-glass/evidenceVisualModel.ts: evidence-backed presentation projection.
- This document: architecture, material model, invariants, and acceptance criteria.

## 12. Acceptance status

The CSS token layer and WebGL2 renderer foundation are implementation artifacts. The shader is an approximate screen-space material model. Integration into application routes, real scene-texture production, cross-browser visual validation, GPU profiling, and device-level accessibility testing remain pending until executed and recorded.

**Release rule:** Call this an implemented foundation only. Do not call it production-validated, physically accurate, or evidence-certified until the validation plan has actual test artifacts.
