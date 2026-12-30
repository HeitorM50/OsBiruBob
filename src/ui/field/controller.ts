/**
 * Runs the needle field: reads the page, picks formations and draws frames.
 * It only decorates. Every figure it shows also exists as text in the page.
 */
import {
  SLOT, SLOT_COUNT, countNeedles, matchRounds, needleCounts, tokensPerNeedle, totalTokens,
  type Band, type Count, type Slot,
} from "./bands";
import { FIRST_RUN, SECOND_RUN } from "./example";
import { HATCH, layoutBands, layoutField, type BandLayout, type Box, type Edges } from "./layout";
import { createRenderer, seeded, type Needle } from "./renderer";

export type FieldScene =
  | { kind: "landing"; dragging: boolean }
  | { kind: "bands"; bands: readonly Band[]; hover: Slot | null; cuts: readonly Slot[]; added: number }
  | { kind: "rounds"; first: readonly Band[]; second: readonly Band[] }
  | { kind: "lines"; lines: number; marked: readonly number[] }
  | { kind: "idle" };

export interface FieldController {
  show(scene: FieldScene): void;
  dispose(): void;
}

type Rgb = readonly [number, number, number];
const hex = (value: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as unknown as Rgb;
const YELLOW = hex("#ffc400");
const INK = hex("#111110");
const GREYS: readonly Rgb[] = [
  "#a3a198", "#ffc400", "#c4c2b9", "#c4c2b9", "#8f8d85",
  "#ffffff", "#d8d6ce", "#74726b", "#ffffff", "#c4c2b9",
].map(hex);

const clamp = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const ACTS = ["hero", "bands", "waste", "after", "magnet"] as const;
const STILL: readonly [number, number, number, number] = [0, 0, 0, 0];
const narrow = (): boolean => window.innerWidth <= 900;

/** A test for "is this pixel close to a letter?", drawn from the real text. */
function letterMask(act: HTMLElement, width: number, height: number): (x: number, y: number) => boolean {
  const scale = 0.5;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) return () => false;
  const top = pinTop(act);
  pen.scale(scale, scale);
  pen.lineJoin = "round";
  for (const element of act.querySelectorAll<HTMLElement>("[data-clear]")) {
    if (element.dataset.clear === "box") {
      const box = element.getBoundingClientRect();
      pen.lineWidth = 20;
      pen.beginPath();
      pen.rect(box.left, box.top - top - 3, box.width, box.height + 8);
      pen.fill();
      pen.stroke();
      continue;
    }
    const style = getComputedStyle(element);
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const word of (node.nodeValue ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const box = range.getBoundingClientRect();
        if (box.width === 0) continue;
        if (element.dataset.clear === "text") {
          pen.lineWidth = 16;
          pen.beginPath();
          pen.rect(box.left - 3, box.top - top + 3, box.width + 6, box.height - 6);
          pen.fill();
          pen.stroke();
          continue;
        }
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const size = pen.measureText(word[0]);
        const baseline = box.top - top + box.height / 2 + (size.fontBoundingBoxAscent - size.fontBoundingBoxDescent) / 2;
        pen.save();
        pen.translate(box.left, baseline);
        pen.scale(box.width / size.width, 1);
        pen.lineWidth = Math.max(16, parseFloat(style.fontSize) * 0.29);
        pen.strokeText(word[0], 0, 0);
        pen.fillText(word[0], 0, 0);
        pen.restore();
      }
    }
  }
  const pixels = pen.getImageData(0, 0, canvas.width, canvas.height).data;
  return (x, y) => {
    const column = Math.floor(x * scale);
    const row = Math.floor(y * scale);
    if (column < 0 || row < 0 || column >= canvas.width || row >= canvas.height) return false;
    return pixels[(row * canvas.width + column) * 4 + 3] > 90;
  };
}

const pinTop = (act: HTMLElement): number =>
  (act.firstElementChild ?? act).getBoundingClientRect().top;

export function createField(canvas: HTMLCanvasElement, wires: SVGSVGElement): FieldController | null {
  const maybe = createRenderer(canvas);
  if (!maybe) return null;
  const renderer = maybe;
  const root = document.documentElement;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let still = reduced?.matches ?? false;

  let scene: FieldScene = { kind: "landing", dragging: false };
  let shown = "";
  let phase = 0;
  let phaseTarget = 0;
  let pointer: [number, number] = [window.innerWidth * 0.7, window.innerHeight * 0.45];
  let pointerTarget: [number, number] = [...pointer];
  let touched = false;
  let pull = 0;
  let intro = still ? 1 : 0;
  let time = 0;
  let darkness = 0;
  let from = "hero";
  let to = "hero";
  let morphStart: number | null = null;
  let flip = false;
  let layout: BandLayout | null = null;
  let landingLayout: BandLayout | null = null;
  let last = 0;
  let request = 0;
  let quiet = 0;
  let viewWidth = 0;
  const pose = new Float32Array(SLOT_COUNT * 4);
  const poseTarget = new Float32Array(SLOT_COUNT * 4);
  for (let i = 0; i < SLOT_COUNT; i++) pose[i * 4 + 3] = 1;
  const colour = new Float32Array(SLOT_COUNT * 4);

  const total = countNeedles(FIRST_RUN);
  const mixed = Uint32Array.from({ length: total }, (_, i) => i);
  const random = seeded(11);
  for (let i = total - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  const shuffled = new Uint32Array(total);
  mixed.forEach((needle, position) => { shuffled[needle] = position; });
  const slotOf = new Uint8Array(total);
  FIRST_RUN.reduce((start, [slot, n]) => (slotOf.fill(slot, start, start + n), start + n), 0);

  const acts = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("[data-act]")];
  const bandStyle = (pitch: number) => ({
    // Tight rows read as lines. Far apart, each needle has to stand on its own.
    length: pitch * (pitch > 16 ? 0.72 : 1.25), width: Math.max(0.9, pitch * (pitch > 16 ? 0.14 : 0.42)), free: 0, focus: STILL,
  });

  function putBands(name: string, target: BandLayout): void {
    renderer.set(name, target.needles.length, bandStyle(target.pitch), (i) => {
      const n = target.needles[i];
      return [n.x, n.y, n.angle, n.slot, 1];
    });
  }

  function putRounds(name: string, box: Box, first: readonly Count[], second: readonly Count[]): BandLayout {
    const { place, left } = matchRounds(first, second);
    const size = countNeedles(second);
    const list: Count[] = left > 0 ? [[SLOT.gone, left], ...second] : [...second];
    const target = layoutBands(box, list, narrow() ? 5 : 12);
    renderer.set(name, place.length, bandStyle(target.pitch), (i) => {
      if (place[i] < 0) return null;
      const stays = place[i] < size;
      const n = target.needles[stays ? left + place[i] : place[i] - size];
      return [n.x, n.y, n.angle, n.slot, stays ? 1 : 0.22];
    });
    return target;
  }

  function buildLanding(): void {
    const list = acts();
    if (list.length < ACTS.length) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const small = narrow();
    const head: Edges[] = [...document.querySelectorAll("[data-field-header] button, [data-field-header] .file")]
      .map((b) => b.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .map((r) => [r.left - 14, r.top - 2, r.right + 14, r.bottom + 2] as const);

    const fill = (
      name: string, count: number, holes: readonly Edges[], ratio: number, thickness: number,
      focus: readonly [number, number, number, number], act: HTMLElement | null,
      at: (index: number, cell: (k: number) => readonly [number, number], pitch: number) => Needle
    ): void => {
      const { cells, pitch } = layoutField(
        width, height, count, [...head, ...holes], act ? letterMask(act, width, height) : undefined
      );
      const skip = Math.max(0, Math.floor((cells.length - count) / 2));
      renderer.set(
        name, total,
        { length: pitch * ratio, width: Math.max(1, pitch * thickness), free: 1, focus },
        (i) => at(i, (k) => cells[Math.min(cells.length - 1, k + skip)], pitch)
      );
    };

    fill("hero", total, [], 1.5, 0.2, small ? [width * 0.62, height * 0.5, 1, 0] : [width * 0.7, height * 0.47, 1, 0],
      list[0], (i, cell) => [...cell(shuffled[i]), 0, slotOf[i], 1]);

    landingLayout = layoutBands(
      small ? [18, height * 0.27, width - 36, height * 0.42] : [width * 0.4, 92, width * 0.38, height - 150],
      FIRST_RUN, small ? 7 : 14
    );
    putBands("bands", landingLayout);

    const isWaste = (slot: number): boolean => slot === SLOT.idle || slot === SLOT.skills;
    const kept = FIRST_RUN.filter(([slot]) => !isWaste(slot));
    const box: Box = small
      ? [width * 0.56, height * 0.4, width * 0.44 - 18, height * 0.34]
      : [width * 0.66, height * 0.2, width * 0.34 - 52, height * 0.62];
    const rest = layoutBands(box, kept, 5);
    const loose = new Int32Array(total).fill(-1);
    let wasted = 0;
    mixed.forEach((needle) => { if (isWaste(slotOf[needle])) loose[needle] = wasted++; });
    let next = 0;
    const settled = Int32Array.from(slotOf, (slot) => (isWaste(slot) ? -1 : next++));
    fill("waste", wasted, [[box[0] - 18, box[1] - 18, rest.right + 18, rest.bottom + 18]], 1.25, 0.17,
      [small ? width * 0.5 : width * 0.3, height * 0.55, 1, 0], list[2], (i, cell, pitch) => {
        if (loose[i] >= 0) return [...cell(loose[i]), 0, slotOf[i], 1];
        const n = rest.needles[settled[i]];
        return [n.x, n.y, n.angle, n.slot, Math.min(1, rest.pitch / pitch)];
      });

    putRounds("after",
      small ? [18, height * 0.25, width - 36, height * 0.36] : [width * 0.56, 92, width * 0.44 - 52, height - 150],
      FIRST_RUN, SECOND_RUN);

    const drop = document.querySelector("[data-drop]")?.getBoundingClientRect();
    if (drop) {
      const top = pinTop(list[4]);
      fill("magnet", total, [[drop.left, drop.top - top, drop.right, drop.bottom - top]], 1.45, 0.2,
        [drop.left + drop.width / 2, drop.top - top + drop.height / 2, 0, 1], null,
        (i, cell) => [...cell(shuffled[i]), 0, slotOf[i], 1]);
    }
  }

  const toolBox = (): Box => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    return narrow() ? [18, 116, width - 36, height * 0.44 - 130] : [52, 104, width * 0.46 - 148, height - 164];
  };

  function buildTool(name: string): void {
    if (scene.kind === "bands") {
      const unit = tokensPerNeedle(totalTokens(scene.bands));
      layout = layoutBands(toolBox(), needleCounts(scene.bands, unit), narrow() ? 5 : 14);
      const target = layout;
      const extra = Math.min(
        renderer.capacity - target.needles.length, Math.max(0, Math.round(scene.added / unit))
      );
      renderer.set(name, target.needles.length + extra, bandStyle(target.pitch), (i) => {
        const n = target.needles[i];
        if (n) return [n.x, n.y, n.angle, n.slot, 1];
        const k = i - target.needles.length;
        return [
          target.left + ((k % target.columns) + 0.5) * target.pitch,
          (Math.floor(k / target.columns) + 0.5) * target.pitch, HATCH[SLOT.added], SLOT.added, 1,
        ];
      });
    } else if (scene.kind === "rounds") {
      const unit = tokensPerNeedle(Math.max(totalTokens(scene.first), totalTokens(scene.second)));
      layout = putRounds(name, toolBox(), needleCounts(scene.first, unit), needleCounts(scene.second, unit));
    } else if (scene.kind === "lines") {
      const unit = tokensPerNeedle(scene.lines);
      const marked = new Set(scene.marked.map((line) => Math.floor((line - 1) / unit)));
      layout = layoutBands(toolBox(), [[SLOT.talk, Math.max(1, Math.ceil(scene.lines / unit))]], 0, 130);
      const target = layout;
      renderer.set(name, target.needles.length, bandStyle(target.pitch), (i) => {
        const n = target.needles[i];
        return marked.has(i) ? [n.x, n.y, Math.PI / 4, SLOT.idle, 1] : [n.x, n.y, n.angle, SLOT.tools, 1];
      });
    } else {
      layout = null;
      const [x, y, w, h] = toolBox();
      const { cells, pitch } = layoutField(w, h, 1200, []);
      renderer.set(name, cells.length, {
        length: pitch * 1.3, width: Math.max(1, pitch * 0.14), free: 1, focus: [x + w / 2, y + h / 2, 1, 0],
      }, (i) => [cells[i][0] + x, cells[i][1] + y, 0, SLOT.gone, 1]);
    }
  }

  /** Only what changes needle positions. Hover and switches only move bands. */
  const shapeOf = (s: FieldScene): string => {
    const list = (bands: readonly Band[]): string => bands.map((b) => `${b.slot}:${b.tokens}`).join();
    if (s.kind === "bands") return `bands ${list(s.bands)} +${s.added}`;
    if (s.kind === "rounds") return `rounds ${list(s.first)} | ${list(s.second)}`;
    if (s.kind === "lines") return `lines ${s.lines} ${s.marked.join()}`;
    return s.kind;
  };

  function size(): void {
    viewWidth = window.innerWidth;
    renderer.resize(viewWidth, canvas.clientHeight || window.innerHeight);
  }

  function aim(): void {
    for (let i = 0; i < SLOT_COUNT; i++) poseTarget.set([0, 0, 0, 1], i * 4);
    poseTarget[SLOT.added * 4 + 3] = 0;
    if (scene.kind !== "bands" || !layout) return;
    if (scene.hover !== null) {
      for (const slot of layout.bands.keys()) {
        if (slot === scene.hover) {
          poseTarget.set([narrow() ? 0 : 18, 0, Math.PI / 2 - HATCH[slot], 1.25], slot * 4);
        } else poseTarget[slot * 4 + 3] = 0.42;
      }
    }
    if (scene.cuts.length === 0) return;
    // What stays closes up downwards; an added band slides in under the first.
    const order = [...layout.bands.entries()];
    const adds = scene.added > 0 && scene.cuts.includes(SLOT.added);
    const unit = tokensPerNeedle(totalTokens(scene.bands));
    const addedHeight = adds
      ? Math.ceil(Math.round(scene.added / unit) / layout.columns) * layout.pitch + layout.gap : 0;
    let shift = 0;
    for (let i = order.length - 1; i >= 0; i--) {
      const [slot, band] = order[i];
      if (scene.cuts.includes(slot)) {
        shift += band.height + layout.gap;
        poseTarget.set([-window.innerWidth * (narrow() ? 1.2 : 0.6), 0, 2.4, 1], slot * 4);
        continue;
      }
      if (i === 0 && adds) {
        const under = order[1]?.[1].top ?? layout.bottom + layout.gap;
        poseTarget.set([0, under + shift - addedHeight, 0, 1], SLOT.added * 4);
        shift -= addedHeight;
      }
      poseTarget[slot * 4 + 1] = shift;
    }
  }

  function paintColours(): void {
    const flagged = new Set<number>([SLOT.idle]);
    if (scene.kind === "landing") flagged.add(SLOT.skills);
    const bands = scene.kind === "bands" ? scene.bands : scene.kind === "rounds" ? [...scene.first, ...scene.second] : [];
    for (const band of bands) if (band.waste) flagged.add(band.slot);
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const lit = flagged.has(slot) ? YELLOW : GREYS[slot];
      for (let k = 0; k < 3; k++) colour[slot * 4 + k] = lerp(INK[k], lit[k], darkness);
      colour[slot * 4 + 3] = flagged.has(slot) ? 0.55 : 0;
    }
  }

  const paths = Array.from({ length: SLOT_COUNT }, () => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    wires.append(path);
    return path;
  });

  function drawWires(): void {
    const landing = scene.kind === "landing";
    const source = landing ? landingLayout : layout;
    const opacity = narrow() || !source ? 0
      : landing ? smooth(0.86, 1, phase) * (1 - smooth(1.05, 1.2, phase))
      : scene.kind === "bands" && morphStart === null ? 1 : 0;
    paths.forEach((path, slot) => {
      const band = source?.bands.get(slot as Slot);
      const label = opacity > 0.02 && band ? document.querySelector(`[data-band="${slot}"]`) : null;
      if (!label || !band || !source) { path.style.opacity = "0"; return; }
      const box = label.getBoundingClientRect();
      const x = source.right + 8 + pose[slot * 4];
      const endY = box.top + (landing ? 17 : box.height / 2);
      const visible = endY > 80 && endY < window.innerHeight - 10;
      path.setAttribute("d", `M${x} ${band.middle}h10L${box.left - 36} ${endY}H${box.left - 14}`);
      path.style.opacity = visible ? String(opacity) : "0";
      path.style.stroke = colour[slot * 4 + 3] > 0 ? "#ffc400" : "#8b8981";
    });
  }

  function frame(now: number): void {
    request = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (!still) time += dt * (scene.kind === "landing" && scene.dragging ? 3.5 : 1);
    const ease = (speed: number): number => (still ? 1 : 1 - Math.exp(-dt * speed));
    if (intro < 1) intro = still ? 1 : Math.min(1, intro + dt / 1.9);
    const landing = scene.kind === "landing";

    let motion = 0;
    let shiftY = 0;
    if (landing) {
      phase += (phaseTarget - phase) * ease(7);
      if (Math.abs(phaseTarget - phase) < 0.0004) phase = phaseTarget;
      if (phase >= 3.99) {
        const lastAct = acts()[4];
        if (lastAct) shiftY = Math.min(0, pinTop(lastAct));
      }
    } else if (morphStart !== null && now - morphStart >= 1000) morphStart = null;

    if (!touched && !still && landing) {
      pointerTarget = [
        window.innerWidth * (0.66 + 0.17 * Math.sin(time * 0.5)),
        window.innerHeight * (0.48 + 0.24 * Math.sin(time * 0.73)),
      ];
    }
    for (const k of [0, 1] as const) {
      const step = (pointerTarget[k] - pointer[k]) * ease(9);
      pointer[k] += step;
      motion += Math.abs(step) * 0.01;
    }
    const pullTarget = still ? 0 : landing ? (touched ? 0.55 : 0.33) : touched ? 0.5 : 0;
    pull += (pullTarget - pull) * ease(6);

    const darkTarget = !landing ? 1
      : phase < 2.5 ? smooth(0.3, 0.5, phase)
      : phase < 3.5 ? 1 - smooth(2.35, 2.55, phase) : smooth(3.35, 3.55, phase);
    darkness += (darkTarget - darkness) * ease(12);
    motion += Math.abs(darkTarget - darkness);

    aim();
    for (let i = 0; i < pose.length; i++) {
      const step = (poseTarget[i] - pose[i]) * ease(i % 4 === 3 ? 8 : 5.2);
      pose[i] += step;
      motion += Math.abs(step);
    }
    paintColours();
    const step = Math.min(3, Math.floor(phase));
    renderer.draw({
      from: landing ? ACTS[step] : from,
      to: landing ? ACTS[step + 1] : to,
      mix: landing ? phase - step : morphStart === null ? 1 : (now - morphStart) / 1000,
      time, pull, shiftY, pointer, pose, colour, intro: 1 - (1 - intro) ** 3,
    });
    drawWires();
    root.style.background = `rgb(${INK.map((v, i) => Math.round(lerp(YELLOW[i], v, darkness) * 255)).join()})`;
    root.classList.toggle("field-dark", darkness > 0.5);
    root.classList.toggle("field-past", landing && shiftY < -8);

    const moving = scene.kind === "landing" || scene.kind === "idle" || morphStart !== null || motion > 0.003;
    quiet = moving ? 0 : quiet + 1;
    if (!still && quiet < 8 && !document.hidden) kick();
  }
  const kick = (): void => { if (!request) request = requestAnimationFrame(frame); };
  function wake(): void {
    quiet = 0;
    if (!request) last = performance.now() - 16;
    kick();
  }

  function onScroll(): void {
    if (scene.kind === "landing") {
      phaseTarget = acts().slice(1).reduce(
        (sum, act) => sum + clamp(1 - act.getBoundingClientRect().top / window.innerHeight), 0
      );
      if (still) phase = phaseTarget;
    }
    wake();
  }

  function rebuild(): void {
    size();
    if (scene.kind === "landing") buildLanding();
    else { buildTool(to); }
    onScroll();
  }

  let resizeTimer = 0;
  function onResize(): void {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      // Phones resize when the address bar hides: the field is already tall enough.
      if (narrow() && window.innerWidth === viewWidth) return;
      rebuild();
    }, 90);
  }
  const onPointer = (event: PointerEvent): void => {
    pointerTarget = [event.clientX, event.clientY];
    touched = true;
    wake();
  };
  const onLeave = (): void => { touched = false; wake(); };
  const onMotion = (): void => { still = reduced?.matches ?? false; wake(); };
  const onLost = (event: Event): void => {
    event.preventDefault();
    dispose();
    root.classList.add("no-field");
  };

  let disposed = false;
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(request);
    window.clearTimeout(resizeTimer);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("pointerdown", onPointer);
    root.removeEventListener("pointerleave", onLeave);
    document.removeEventListener("visibilitychange", wake);
    reduced?.removeEventListener("change", onMotion);
    canvas.removeEventListener("webglcontextlost", onLost);
    paths.forEach((path) => path.remove());
    root.classList.remove("field-dark", "field-past");
    root.style.background = "";
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize);
  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("pointerdown", onPointer, { passive: true });
  root.addEventListener("pointerleave", onLeave);
  document.addEventListener("visibilitychange", wake);
  reduced?.addEventListener("change", onMotion);
  canvas.addEventListener("webglcontextlost", onLost);
  void document.fonts?.ready.then(() => { if (!disposed) rebuild(); });

  return {
    show(next) {
      if (disposed) return;
      const wasLanding = scene.kind === "landing";
      const shape = shapeOf(next);
      scene = next;
      if (shape === shown) { wake(); return; }
      const first = shown === "";
      shown = shape;
      size();
      if (next.kind === "landing") {
        buildLanding();
        onScroll();
        phase = phaseTarget;
        return;
      }
      intro = 1;
      const previous = wasLanding ? ACTS[Math.round(phase)] : to;
      flip = !flip;
      const target = flip ? "tool-a" : "tool-b";
      buildTool(target);
      from = !first && renderer.has(previous) && previous !== target ? previous : target;
      to = target;
      morphStart = still || from === to ? null : performance.now();
      wake();
    },
    dispose,
  };
}
