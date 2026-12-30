/**
 * Draws up to a few tens of thousands of needles in one instanced WebGL2 call.
 * Positions are CSS pixels. The GPU moves and turns every needle.
 */
import { SLOT_COUNT } from "./bands";

/** [x, y, resting angle, slot, relative length from 0 to 1] */
export type Needle = readonly [number, number, number, number, number];

export interface Style {
  length: number;
  width: number;
  /** 1 follows the swirl and the pointer, 0 keeps the resting angle. */
  free: number;
  /** x, y, swirl, and 1 for the faster pulse around a drop target. */
  focus: readonly [number, number, number, number];
}

export interface Frame {
  from: string;
  to: string;
  mix: number;
  time: number;
  pull: number;
  intro: number;
  shiftY: number;
  pointer: readonly [number, number];
  /** Per slot: x, y, turn, scale. */
  pose: Float32Array;
  /** Per slot: r, g, b, extra width of flagged bands. */
  colour: Float32Array;
}

export interface Renderer {
  readonly capacity: number;
  resize(width: number, height: number): void;
  set(name: string, count: number, style: Style, at: (index: number) => Needle | null): void;
  has(name: string): boolean;
  draw(frame: Frame): void;
}

const CAPACITY = 24_000;

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec4 a; layout(location=1) in vec4 b; layout(location=2) in vec4 seed;
uniform vec2 uSize, uPointer; uniform vec4 uStyleA, uStyleB, uFocusA, uFocusB;
uniform vec4 uPose[${SLOT_COUNT}], uColour[${SLOT_COUNT}];
uniform float uShift, uMix, uTime, uPixel, uPull, uIntro;
out vec2 at; flat out vec2 half_; flat out vec3 colour;
vec2 twice(float x) { return vec2(cos(2. * x), sin(2. * x)); }
void swirl(vec2 p, vec4 f, out float angle, out float len) {
  vec2 d = p - f.xy; float r = length(d), th = atan(d.y, d.x);
  angle = th + f.z * (1.12 + .42 * sin(r * .0085 - uTime * .55))
    + f.z * .28 * sin(p.x * .006 + uTime * .3) * sin(p.y * .007 - uTime * .24);
  float w = .5 + .5 * sin(r * .021 + uTime * (f.w > .5 ? 2.4 : .9) + f.z * th * 2.);
  len = .30 + .95 * w * w;
}
void main() {
  float t = clamp(uMix * 1.55 - seed.x * .55, 0., 1.); t = t * t * (3. - 2. * t);
  int ga = int(a.w), gb = int(b.w); vec4 pose = mix(uPose[ga], uPose[gb], t);
  vec2 p = mix(a.xy, b.xy, t), d = b.xy - a.xy;
  p += vec2(-d.y, d.x) * sin(3.14159 * t) * (seed.y - .35) * .34 + pose.xy;
  float aa, la, ab, lb; swirl(p, uFocusA, aa, la); swirl(p, uFocusB, ab, lb);
  vec2 dir = mix(mix(twice(a.z), twice(aa), uStyleA.z), mix(twice(b.z), twice(ab), uStyleB.z), t);
  float len = mix(uStyleA.x * mix(1., la, uStyleA.z), uStyleB.x * mix(1., lb, uStyleB.z), t) * mix(fract(a.w), fract(b.w), t) * 2.;
  float free = mix(uStyleA.z, uStyleB.z, t);
  float wid = mix(uStyleA.y, uStyleB.y, t) * (1. + mix(uColour[ga].a, uColour[gb].a, t) * (1. - free));
  vec2 m = p - uPointer + vec2(0., uShift); float reach = mix(90., 190., free);
  float f = exp(-dot(m, m) / (reach * reach)) * uPull;
  dir = mix(dir, twice(atan(m.y, m.x)), f * .95);
  float angle = .5 * atan(dir.y, dir.x) + pose.z + (1. - uIntro) * (seed.z * 26. + 8.) + sin(3.14159 * t) * (seed.z - .5) * 5.;
  len *= (1. + f * .75) * pose.w * mix(.25, 1., uIntro); wid *= 1. + f * .35;
  colour = mix(uColour[ga].rgb, uColour[gb].rgb, t);
  half_ = vec2(max(len, wid), wid) * .5;
  vec2 corner = vec2((gl_VertexID & 1) * 2 - 1, (gl_VertexID & 2) - 1); at = corner * (half_ + 1. / uPixel);
  float c = cos(angle), s = sin(angle); p += vec2(c * at.x - s * at.y, s * at.x + c * at.y);
  if (pose.w < .01 || len < .01) p = vec2(-99.);
  p.y += uShift; gl_Position = vec4(p / uSize * 2. - 1., 0, 1); gl_Position.y *= -1.;
}`;

const FRAGMENT = `#version 300 es
precision highp float; in vec2 at; flat in vec2 half_; flat in vec3 colour; uniform float uPixel; out vec4 o;
void main() { vec2 d = abs(at) - half_; float a = clamp(.5 - max(d.x, d.y) * uPixel, 0., 1.); o = vec4(colour * a, a); }`;

/** Small seeded generator: the same page always draws the same field. */
export function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Returns null when the browser cannot draw it. The page works without it. */
export function createRenderer(canvas: HTMLCanvasElement): Renderer | null {
  if (typeof WebGL2RenderingContext === "undefined") return null;
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: true, premultipliedAlpha: true });
  if (!gl) return null;

  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const uniforms = new Map<string, WebGLUniformLocation | null>();
  const u = (name: string): WebGLUniformLocation | null => {
    if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
    return uniforms.get(name) ?? null;
  };

  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: CAPACITY * 4 }, seeded(7)), gl.STATIC_DRAW);
  for (const location of [0, 1, 2]) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribDivisor(location, 1);
  }
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const formations = new Map<string, { buffer: WebGLBuffer | null; style: Style; count: number }>();
  const data = new Float32Array(CAPACITY * 4);
  let width = 1;
  let height = 1;
  let ratio = 1;

  return {
    capacity: CAPACITY,
    has: (name) => formations.has(name),
    resize(w, h) {
      width = w;
      height = h;
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    },
    set(name, count, style, at) {
      data.fill(-99);
      for (let i = 0; i < CAPACITY; i++) {
        const needle = i < count ? at(i) : null;
        // A needle without a place keeps length zero, which hides it.
        if (needle === null) { data[i * 4 + 2] = 0; data[i * 4 + 3] = 0; continue; }
        data[i * 4] = needle[0];
        data[i * 4 + 1] = needle[1];
        data[i * 4 + 2] = needle[2];
        data[i * 4 + 3] = needle[3] + Math.min(0.98, needle[4]) * 0.5;
      }
      const buffer = formations.get(name)?.buffer ?? gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      formations.set(name, { buffer, style, count: Math.min(count, CAPACITY) });
    },
    draw(frame) {
      const from = formations.get(frame.from);
      const to = formations.get(frame.to);
      if (!from || !to) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (const [location, side] of [[0, from], [1, to]] as const) {
        gl.bindBuffer(gl.ARRAY_BUFFER, side.buffer);
        gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 0, 0);
        const suffix = location === 0 ? "A" : "B";
        gl.uniform4f(u(`uStyle${suffix}`), side.style.length, side.style.width, side.style.free, 0);
        gl.uniform4f(u(`uFocus${suffix}`), ...side.style.focus);
      }
      gl.uniform2f(u("uSize"), width, height);
      gl.uniform2f(u("uPointer"), frame.pointer[0], frame.pointer[1]);
      gl.uniform4fv(u("uPose"), frame.pose);
      gl.uniform4fv(u("uColour"), frame.colour);
      gl.uniform1f(u("uMix"), frame.mix);
      gl.uniform1f(u("uShift"), frame.shiftY);
      gl.uniform1f(u("uTime"), frame.time);
      gl.uniform1f(u("uPixel"), ratio);
      gl.uniform1f(u("uPull"), frame.pull);
      gl.uniform1f(u("uIntro"), frame.intro);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.max(from.count, to.count));
    },
  };
}
