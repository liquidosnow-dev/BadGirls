import { LIQUID_GLASS_FRAGMENT_SHADER, LIQUID_GLASS_VERTEX_SHADER } from './shaders';

export interface LiquidGlassOptions {
  maxDevicePixelRatio?: number;
  radius?: number;
  thickness?: number;
  ior?: number;
  roughness?: number;
  dispersion?: number;
  tint?: [number, number, number];
  edgeColor?: [number, number, number];
  opacity?: number;
  specular?: number;
  pointerStrength?: number;
  animate?: boolean;
}
export type LiquidGlassSceneSource = HTMLCanvasElement | HTMLImageElement | HTMLVideoElement | ImageBitmap;

const DEFAULTS: Required<LiquidGlassOptions> = {
  maxDevicePixelRatio: 1.5, radius: 0.06, thickness: 0.055, ior: 1.18,
  roughness: 0.16, dispersion: 0.0025, tint: [0.78, 0.94, 1],
  edgeColor: [0.22, 0.84, 1], opacity: 0.24, specular: 0.8,
  pointerStrength: 0.012, animate: false,
};
const QUAD = new Float32Array([
  -1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1,
  -1, 1, 0, 1, 1, -1, 1, 0, 1, 1, 1, 1,
]);

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to allocate WebGL shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Unknown shader compilation error';
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}
function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, LIQUID_GLASS_VERTEX_SHADER);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, LIQUID_GLASS_FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!program) throw new Error('Unable to allocate WebGL program');
  gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
  gl.deleteShader(vertex); gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program); throw new Error(log);
  }
  return program;
}

export class LiquidGlassRenderer {
  private readonly gl: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private vao!: WebGLVertexArrayObject;
  private buffer!: WebGLBuffer;
  private texture!: WebGLTexture;
  private options: Required<LiquidGlassOptions>;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private width = 1;
  private height = 1;
  private startTime = performance.now();
  private frameId: number | null = null;
  private visible = true;
  private disposed = false;
  private pointerX = 0.5;
  private pointerY = 0.5;
  private sceneReady = false;
  private sceneSource: LiquidGlassSceneSource | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, options: LiquidGlassOptions = {}) {
    this.options = { ...DEFAULTS, ...options };
    const gl = canvas.getContext('webgl2', {
      alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power',
    });
    if (!gl) throw new Error('WebGL2 unavailable; use the CSS Liquid Glass fallback');
    this.gl = gl;
    this.createResources();
    this.resize();
  }

  private createResources(): void {
    const gl = this.gl;
    this.program = createProgram(gl);
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    const texture = gl.createTexture();
    if (!vao || !buffer || !texture) throw new Error('Unable to allocate Liquid Glass resources');
    this.vao = vao; this.buffer = buffer; this.texture = texture;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW);
    const stride = 4 * Float32Array.BYTES_PER_ELEMENT;
    const position = gl.getAttribLocation(this.program, 'a_position');
    const uv = gl.getAttribLocation(this.program, 'a_uv');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(uv);
    gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, stride, 2 * Float32Array.BYTES_PER_ELEMENT);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);

    const names = ['u_scene','u_resolution','u_pointer','u_time','u_radius','u_thickness','u_ior','u_roughness','u_dispersion','u_tint','u_edgeColor','u_opacity','u_specular','u_pointerStrength'];
    this.uniforms = {};
    for (const name of names) this.uniforms[name] = gl.getUniformLocation(this.program, name);
    gl.useProgram(this.program);
    gl.uniform1i(this.uniforms.u_scene!, 0);
    this.resizeViewportOnly();
    if (this.sceneSource) this.uploadScene(this.sceneSource);
  }

  private resizeViewportOnly(): void {
    this.gl.viewport(0, 0, this.width, this.height);
  }

  private uploadScene(source: LiquidGlassSceneSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.sceneReady = true;
  }

  /** Recreate all context-owned resources and re-upload the last supplied scene. */
  restoreContext(): void {
    if (this.disposed) return;
    this.stop();
    this.createResources();
    this.startTime = performance.now();
    this.resize();
    if (this.options.animate && this.visible) this.start();
    else this.draw();
  }

  /** Upload an explicitly supplied scene. This renderer does not capture DOM. */
  setScene(source: LiquidGlassSceneSource): void {
    if (this.disposed) return;
    this.sceneSource = source;
    this.uploadScene(source);
    this.draw();
  }

  setPointer(clientX: number, clientY: number, bounds: DOMRect): void {
    this.pointerX = Math.min(1, Math.max(0, (clientX - bounds.left) / Math.max(bounds.width, 1)));
    this.pointerY = 1 - Math.min(1, Math.max(0, (clientY - bounds.top) / Math.max(bounds.height, 1)));
    if (!this.options.animate) this.draw();
  }
  updateOptions(patch: LiquidGlassOptions): void {
    if (this.disposed) return;
    this.options = { ...this.options, ...patch };
    if (!this.options.animate) this.draw();
  }
  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) this.stop();
    else if (this.options.animate) this.start();
    else this.draw();
  }
  resize(): void {
    if (this.disposed) return;
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, this.options.maxDevicePixelRatio);
    this.width = Math.max(1, Math.round(rect.width * dpr));
    this.height = Math.max(1, Math.round(rect.height * dpr));
    this.canvas.width = this.width; this.canvas.height = this.height;
    this.resizeViewportOnly();
    this.draw();
  }
  start(): void {
    if (this.disposed || !this.visible || this.frameId !== null || !this.options.animate) return;
    const tick = () => {
      if (this.disposed || !this.visible) { this.frameId = null; return; }
      this.draw(); this.frameId = requestAnimationFrame(tick);
    };
    this.frameId = requestAnimationFrame(tick);
  }
  stop(): void {
    if (this.frameId !== null) cancelAnimationFrame(this.frameId);
    this.frameId = null;
  }
  draw(): void {
    if (this.disposed || !this.sceneReady) return;
    const gl = this.gl;
    gl.useProgram(this.program); gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const u = this.uniforms;
    gl.uniform2f(u.u_resolution, this.width, this.height);
    gl.uniform2f(u.u_pointer, this.pointerX, this.pointerY);
    gl.uniform1f(u.u_time, (performance.now() - this.startTime) / 1000);
    gl.uniform1f(u.u_radius, this.options.radius);
    gl.uniform1f(u.u_thickness, this.options.thickness);
    gl.uniform1f(u.u_ior, this.options.ior);
    gl.uniform1f(u.u_roughness, this.options.roughness);
    gl.uniform1f(u.u_dispersion, this.options.dispersion);
    gl.uniform3fv(u.u_tint, this.options.tint);
    gl.uniform3fv(u.u_edgeColor, this.options.edgeColor);
    gl.uniform1f(u.u_opacity, this.options.opacity);
    gl.uniform1f(u.u_specular, this.options.specular);
    gl.uniform1f(u.u_pointerStrength, this.options.pointerStrength);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.stop();
    this.gl.deleteTexture(this.texture); this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao); this.gl.deleteProgram(this.program);
  }
}
