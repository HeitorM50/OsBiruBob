/** Where needles rest. Pure geometry in CSS pixels. */
import type { Count, Slot } from "./bands";

export type Box = readonly [x: number, y: number, width: number, height: number];
export type Edges = readonly [left: number, top: number, right: number, bottom: number];

/** Each band has its own hatch angle, so bands differ by more than colour. */
export const HATCH: readonly number[] = [
  Math.PI / 2, Math.PI / 4, -Math.PI / 4, Math.PI / 4, 0,
  Math.PI / 2, -Math.PI / 4, 0, -Math.PI / 4, 0,
];

export interface Placed { x: number; y: number; angle: number; slot: Slot }
export interface BandLayout {
  needles: Placed[];
  bands: Map<Slot, { top: number; height: number; middle: number }>;
  pitch: number;
  columns: number;
  left: number;
  right: number;
  bottom: number;
  gap: number;
}

/** Stacks bands top to bottom at one scale: equal areas are equal tokens. */
export function layoutBands([x, y, width, height]: Box, counts: readonly Count[], gap: number, largest = 40): BandLayout {
  const total = Math.max(1, counts.reduce((sum, [, n]) => sum + n, 0));
  const room = Math.max(1, height - gap * (counts.length - 1));
  // Rows round up, so shrink until every band fits.
  let pitch = Math.min(largest, Math.sqrt((width * room) / total));
  let columns = 1;
  for (let tries = 0; tries < 60; tries++) {
    columns = Math.max(1, Math.floor(width / pitch));
    const rows = counts.reduce((sum, [, n]) => sum + Math.ceil(n / columns), 0);
    if (rows * pitch <= room) break;
    pitch *= 0.99;
  }
  const needles: Placed[] = [];
  const bands: BandLayout["bands"] = new Map();
  let top = y;
  for (const [slot, n] of counts) {
    const size = Math.ceil(n / columns) * pitch;
    bands.set(slot, { top, height: size, middle: top + size / 2 });
    for (let i = 0; i < n; i++) {
      needles.push({
        x: x + ((i % columns) + 0.5) * pitch,
        y: top + (Math.floor(i / columns) + 0.5) * pitch,
        angle: HATCH[slot],
        slot,
      });
    }
    top += size + gap;
  }
  return { needles, bands, pitch, columns, left: x, right: x + columns * pitch, bottom: top - gap, gap };
}

/** Fills the screen with at least `count` evenly spaced cells around holes. */
export function layoutField(
  width: number,
  height: number,
  count: number,
  holes: readonly Edges[],
  blocked?: (x: number, y: number) => boolean
): { cells: Array<readonly [number, number]>; pitch: number } {
  const fill = (pitch: number): Array<readonly [number, number]> => {
    const cells: Array<readonly [number, number]> = [];
    const columns = Math.ceil(width / pitch);
    const rows = Math.ceil(height / pitch);
    const left = (width - (columns - 1) * pitch) / 2;
    const top = (height - (rows - 1) * pitch) / 2;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const x = left + column * pitch;
        const y = top + row * pitch;
        if (holes.some((h) => x > h[0] && x < h[2] && y > h[1] && y < h[3])) continue;
        if (blocked?.(x, y)) continue;
        cells.push([x, y]);
      }
    }
    return cells;
  };
  let low = 2;
  let high = 80;
  let best = fill(low);
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2;
    const cells = fill(middle);
    if (cells.length >= count) { best = cells; low = middle; } else high = middle;
  }
  return { cells: best, pitch: low };
}
