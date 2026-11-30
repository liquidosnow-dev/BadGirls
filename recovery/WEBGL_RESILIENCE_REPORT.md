# WebGL Runtime Resilience Report

## Executed and verified

The Material Laboratory was run in the sandbox Chromium browser at the local `material-lab` route. The actual canvas acquired WebGL2, the committed vertex and fragment shaders compiled, the program linked, the generated scene texture rendered, telemetry reported a frame time, six range controls updated the displayed material state, and a pointer event reached the canvas. The exact machine-readable record is `../evidence/runtime-evidence.json`; the rendered capture is `../evidence/material-lab-chromium.webp`.

The renderer source compiles and links shaders, uploads a supplied scene, updates optical uniforms, supports pointer input, and disposes resources. The laboratory registers `webglcontextlost` and `webglcontextrestored` listeners and fails closed when loss is observed.

## Not executed

No controlled context-loss event was induced. Consequently, the following remain NOT RUN rather than PASS:

- GPU context-loss event delivery in the target browser.
- Program and VAO reconstruction after restoration.
- Scene texture re-upload after restoration.
- Material state preservation after restoration.
- Repeated loss/restoration cycles.
- Firefox, Safari, WebKit-device, Android, iOS, or physical GPU lanes.
- Sustained performance qualification or a 120fps claim.

## Recommendation

Keep the current desktop Chromium lane as evidence-backed local operation. Before a broader release claim, add a test harness capable of inducing or simulating browser context events while verifying resource reconstruction against real WebGL objects, then run separate browser/device lanes. Do not relabel the current empty `contextEvents` array as resilience success.
