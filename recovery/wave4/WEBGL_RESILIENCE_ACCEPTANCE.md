# Wave 4 WebGL Resilience Acceptance

**Status:** PASS for the tested Chromium sandbox path; cross-browser/device coverage remains UNKNOWN.

## Implementation

`LiquidGlassRenderer` now reconstructs the program, VAO, vertex buffer, texture, uniform locations, viewport and scene upload after context restoration. The last explicitly supplied scene source and optical options remain in renderer state. `LiquidGlassLabView` stops rendering on loss, invokes reconstruction on restoration, reruns the runtime probe, and exposes the recovery diagnostic.

## Runtime evidence

Against committed execution candidate `ec18007dbff55cbba483aeab766299da07c57b4d`, the sandbox browser exposed `WEBGL_lose_context`. Three controlled loss/restoration cycles were executed. All three observed loss, reconstructed resources, returned to active rendering, passed shader compilation and program linking, and removed the waiting overlay. The final UI displayed `WebGL context restored; resources reconstructed` and source commit `ec18007dbff5`.

Evidence: [browser console record](../evidence/browser-console-wave4-resilience.txt), [final screenshot](../evidence/material-lab-wave4-resilience.webp).

## Limits

- This is not physical mobile GPU evidence.
- Firefox, Safari/WebKit device, Android, iOS, and physical GPU lanes were not run.
- Resource cleanup under repeated mount/unmount and memory pressure was not independently measured.
- Hosted CI had not yet been rerun against the repaired workflow at the time of this record.
