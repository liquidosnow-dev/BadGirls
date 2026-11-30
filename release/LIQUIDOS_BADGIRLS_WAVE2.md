# LiquidOS BadGirls — Material Laboratory Wave 2

## Release posture

This package contains the first operational LiquidOS WebGL2 Material Laboratory implementation and its evidence-backed acceptance dossier. It is suitable for repository review and local desktop Chromium evaluation. It is **not** a production, mobile, enterprise Protocol 600, or physical-device release.

## Included

- Actual WebGL2 canvas and committed GLSL shader compile/link probe.
- Explicit generated scene texture and live renderer uniforms.
- Material controls for IOR, thickness, roughness, dispersion, specular, and pointer response.
- Runtime telemetry, source commit display, shader digest, freshness, diagnostics, and fail-closed unknown evidence.
- Recovery package preserving six accessible external artifacts and Wave 2 discrepancy analysis.
- Requirement-to-evidence matrix, mobile/native gap report, cryptographic audit, and WebGL resilience report.

## Verification

- TypeScript lint: PASS
- Production build: PASS
- Unit tests: 33 passed, 0 failed
- Cross-runtime parity: PASS
- Python hardening: PASS
- Chaos suite: 8/8 passed
- Desktop Chromium WebGL2 execution: PASS
- Shader compilation and program linking: PASS
- Live IOR and pointer interaction: PASS

## Explicit limitations

Context loss/restoration was instrumented but not induced. Firefox, Safari, WebKit-device, Android, iOS, physical GPU, Flutter/mobile/native, 120fps, Protocol 600 six-hundred-node, public-key registry, and enterprise-release lanes remain not run, blocked, or unknown.

The supplied Dart/Flutter artifact is preserved and audited but not imported as operational code because it contains simulated/fallback paths, no runnable project manifest in the checkout, no native build, and no test evidence.

## Review links

- `evidence/ACCEPTANCE_REPORT.md`
- `recovery/UNIFIED_RELEASE_DOSSIER.md`
- `recovery/RELEASE_ACCEPTANCE_MATRIX.md`
- `recovery/DART_FLUTTER_ARTIFACT_AUDIT.md`
