/**
 * Draws the CPC frame buffer on the page canvas. With WebGL, a fragment
 * shader scales the picture to the screen with one of three filters; without
 * it, the plain 2D canvas is used.
 */

export const FILTERS = ['crt', 'sharp', 'smooth'] as const;
export type Filter = (typeof FILTERS)[number];

export interface Renderer {
  /**
   * Draws the screen: `frame` (ABGR pixels, as produced by the video chip)
   * when there is a new one to show, nothing to repaint the last one.
   */
  draw(frame?: Uint32Array): void;
  filter: Filter;
  /** False when the browser has no WebGL: CRT is then a CSS overlay, and Smooth is unavailable. */
  readonly filtered: boolean;
}

const VERTEX = `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  // The frame buffer's first row is the top of the screen.
  vUv = vec2(aPosition.x * 0.5 + 0.5, 0.5 - aPosition.y * 0.5);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const HEADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uSrc;
uniform vec2 uOut;
vec3 texel(vec2 p) { return texture2D(uTex, (floor(p) + 0.5) / uSrc).rgb; }
`;

/** Sharp bilinear: nearest-neighbour inside each pixel, a one-pixel blend on its edges. */
const SHARP = `${HEADER}
void main() {
  vec2 p = vUv * uSrc;
  vec2 scale = max(floor(uOut / uSrc), 1.0);
  vec2 centre = fract(p) - 0.5;
  vec2 range = 0.5 - 0.5 / scale;
  vec2 f = (centre - clamp(centre, -range, range)) * scale + 0.5;
  gl_FragColor = vec4(texture2D(uTex, (floor(p) + f) / uSrc).rgb, 1.0);
}`;

/** Scale2x / EPX: each pixel is split in four, corners take the colour of matching neighbours. */
const SMOOTH = `${HEADER}
bool same(vec3 a, vec3 b) { return all(lessThan(abs(a - b), vec3(0.01))); }
void main() {
  vec2 p = vUv * uSrc;
  vec2 f = fract(p);
  vec3 e = texel(p);
  vec3 b = texel(p + vec2(0.0, -1.0));
  vec3 h = texel(p + vec2(0.0, 1.0));
  vec3 d = texel(p + vec2(-1.0, 0.0));
  vec3 r = texel(p + vec2(1.0, 0.0));
  vec3 vertical = f.y < 0.5 ? b : h;
  vec3 horizontal = f.x < 0.5 ? d : r;
  vec3 oppositeV = f.y < 0.5 ? h : b;
  vec3 oppositeH = f.x < 0.5 ? r : d;
  bool corner = same(vertical, horizontal) && !same(vertical, oppositeH) && !same(horizontal, oppositeV);
  gl_FragColor = vec4(corner ? horizontal : e, 1.0);
}`;

/** A consumer TV: curved glass, dark scanlines that fill out on bright lines, RGB phosphor mask, vignette. */
const CRT = `${HEADER}
vec2 curve(vec2 uv) {
  uv = uv * 2.0 - 1.0;
  uv *= 1.0 + vec2(uv.y * uv.y, uv.x * uv.x) * vec2(0.035, 0.045);
  return uv * 0.5 + 0.5;
}
vec3 toLinear(vec3 c) { return c * c; }
vec3 row(vec2 p) {
  // A little horizontal softness, as from the electron beam.
  float x = p.x - 0.5;
  float fx = fract(x);
  vec3 a = toLinear(texel(vec2(x, p.y)));
  vec3 b = toLinear(texel(vec2(x + 1.0, p.y)));
  return mix(a, b, smoothstep(0.2, 0.8, fx));
}
void main() {
  vec2 uv = curve(vUv);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 p = uv * uSrc;
  vec3 colour = row(p);
  // Scanlines: each line lit in its middle and dark between lines, a little fuller when bright.
  float light = max(colour.r, max(colour.g, colour.b));
  float s = sin(3.14159265 * fract(p.y));
  colour *= mix(0.3, 1.0, pow(s * s, mix(1.0, 0.6, light)));
  float column = mod(gl_FragCoord.x, 3.0);
  vec3 mask = column < 1.0 ? vec3(1.0, 0.8, 0.8) : column < 2.0 ? vec3(0.8, 1.0, 0.8) : vec3(0.8, 0.8, 1.0);
  colour *= mask * 1.55;
  vec2 v = uv * (1.0 - uv);
  colour *= pow(v.x * v.y * 18.0, 0.18);
  gl_FragColor = vec4(sqrt(colour), 1.0);
}`;

const SHADERS: Record<Filter, string> = { sharp: SHARP, smooth: SMOOTH, crt: CRT };

class WebGlRenderer implements Renderer {
  readonly filtered = true;
  /** Each filter's program and the location of its output size, looked up once. */
  private readonly programs = new Map<Filter, { program: WebGLProgram; out: WebGLUniformLocation | null }>();
  /** The largest canvas the GPU can draw, read once per context. */
  private maxViewport: readonly [number, number] = [0, 0];
  /** Byte views of the frames, made once: the video swaps between two buffers. */
  private readonly views = new WeakMap<Uint32Array, Uint8Array>();
  private current: Filter = 'crt';
  /** The GPU dropped the context (driver reset, too many contexts): nothing is drawn until it is back. */
  private lost = false;
  /** The last frame given, uploaded again when the context comes back. */
  private last: Uint32Array | undefined;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGLRenderingContext,
    private readonly width: number,
    private readonly height: number,
  ) {
    this.build();
    // A lost context loses the programs, the buffer and the texture. Cancelling
    // the event asks the browser to restore it; they are then built again.
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      try {
        this.build();
      } catch (error) {
        console.warn('WebGL context restored, but the renderer could not be rebuilt', error);
        return;
      }
      this.lost = false;
      this.draw(this.last);
    });
  }

  /** Makes the GPU objects: the three filter programs, the screen quad and the frame texture. */
  private build(): void {
    const gl = this.gl;
    const { width, height } = this;
    this.programs.clear();
    for (const filter of FILTERS) {
      const program = this.compile(SHADERS[filter]);
      this.programs.set(filter, { program, out: gl.getUniformLocation(program, 'uOut') });
    }
    const [maxWidth, maxHeight] = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    this.maxViewport = [maxWidth, maxHeight];
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.filter = this.current;
  }

  get filter(): Filter {
    return this.current;
  }

  set filter(filter: Filter) {
    const gl = this.gl;
    this.current = filter;
    const program = this.programs.get(filter)?.program;
    if (!program) return;
    gl.useProgram(program);
    const position = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(gl.getUniformLocation(program, 'uTex'), 0);
    gl.uniform2f(gl.getUniformLocation(program, 'uSrc'), this.width, this.height);
    // Sharp bilinear relies on the hardware blend; the other filters read exact texels.
    const sampling = filter === 'sharp' ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, sampling);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, sampling);
  }

  draw(frame?: Uint32Array): void {
    const gl = this.gl;
    if (frame) this.last = frame;
    // The lost event comes after the loss itself: until then, the context answers nothing.
    if (this.lost || gl.isContextLost()) return;
    this.fitCanvas();
    if (frame) {
      let pixels = this.views.get(frame);
      if (!pixels) {
        pixels = new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength);
        this.views.set(frame, pixels);
      }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    }
    const out = this.programs.get(this.current)?.out;
    if (out) gl.uniform2f(out, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Renders at the canvas's real size on screen, so the shader works on device pixels. */
  private fitCanvas(): void {
    const ratio = window.devicePixelRatio || 1;
    // Never past what the GPU can draw: a larger canvas would stay black.
    const [maxWidth, maxHeight] = this.maxViewport;
    const width = Math.min(maxWidth, Math.round(this.canvas.clientWidth * ratio));
    const height = Math.min(maxHeight, Math.round(this.canvas.clientHeight * ratio));
    if (width === 0 || height === 0 || (width === this.canvas.width && height === this.canvas.height)) return;
    this.canvas.width = width;
    this.canvas.height = height;
    this.gl.viewport(0, 0, width, height);
  }

  private compile(fragment: string): WebGLProgram {
    const gl = this.gl;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('WebGL shader unavailable');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(`Shader error: ${gl.getShaderInfoLog(shader) ?? ''}`);
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Shader link error: ${gl.getProgramInfoLog(program) ?? ''}`);
    }
    return program;
  }
}

/** The fallback: the frame buffer copied as is, scaled by the browser (CRT is drawn over it in CSS). */
class CanvasRenderer implements Renderer {
  readonly filtered = false;
  filter: Filter = 'sharp';
  private readonly context: CanvasRenderingContext2D;
  /** An image over each frame, made once: the video swaps between two buffers. */
  private readonly images = new WeakMap<Uint32Array, ImageData>();

  constructor(
    canvas: HTMLCanvasElement,
    private readonly width: number,
    private readonly height: number,
  ) {
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas 2D is not available');
    this.context = context;
  }

  draw(frame?: Uint32Array): void {
    if (!frame) return;
    let image = this.images.get(frame);
    if (!image) {
      image = new ImageData(new Uint8ClampedArray(frame.buffer as ArrayBuffer), this.width, this.height);
      this.images.set(frame, image);
    }
    this.context.putImageData(image, 0, 0);
  }
}

const WEBGL_OPTIONS: WebGLContextAttributes = {
  alpha: false,
  antialias: false,
  preserveDrawingBuffer: false,
};

/**
 * Whether the filters build with this browser's WebGL, tried on a canvas of
 * its own: a canvas keeps the first kind of context it gives, so the page's
 * canvas, once asked for WebGL, could no longer fall back to 2D.
 */
function webGlWorks(width: number, height: number): boolean {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl', WEBGL_OPTIONS);
  if (!gl) return false;
  try {
    new WebGlRenderer(probe, gl, width, height);
    return true;
  } catch (error) {
    console.warn('WebGL renderer failed, using the 2D canvas', error);
    return false;
  } finally {
    // Browsers keep a few WebGL contexts at most: let this one go now.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

export function createRenderer(canvas: HTMLCanvasElement, width: number, height: number): Renderer {
  const gl = webGlWorks(width, height) ? canvas.getContext('webgl', WEBGL_OPTIONS) : null;
  return gl ? new WebGlRenderer(canvas, gl, width, height) : new CanvasRenderer(canvas, width, height);
}
