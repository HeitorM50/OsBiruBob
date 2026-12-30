import { describe, expect, it } from "vitest";
import { SLOT } from "./bands";
import { FIRST_RUN } from "./example";
import { layoutBands, layoutField } from "./layout";

describe("layoutBands", () => {
  it.each([[520, 750], [284, 160], [900, 300]])("keeps every needle inside %ix%i", (w, h) => {
    const layout = layoutBands([10, 20, w, h], FIRST_RUN, 6);
    expect(layout.needles).toHaveLength(17_584);
    expect(layout.bottom).toBeLessThanOrEqual(20 + h + 0.001);
    expect(layout.right).toBeLessThanOrEqual(10 + w + 0.001);
  });

  it("stacks in order without overlap", () => {
    const { bands } = layoutBands([0, 0, 500, 700], FIRST_RUN, 10);
    const talk = bands.get(SLOT.talk)!;
    expect(bands.get(SLOT.other)!.top).toBeCloseTo(talk.top + talk.height + 10);
  });

  it("does not blow up a very short session", () => {
    expect(layoutBands([0, 0, 500, 700], [[SLOT.tools, 2]], 0).pitch).toBe(40);
  });
});

describe("layoutField", () => {
  it("leaves holes and blocked areas clear", () => {
    const { cells } = layoutField(800, 600, 3000, [[100, 100, 300, 300]], (x) => x > 700);
    expect(cells.length).toBeGreaterThanOrEqual(3000);
    expect(cells.some(([x, y]) => x > 100 && x < 300 && y > 100 && y < 300)).toBe(false);
    expect(cells.some(([x]) => x > 700)).toBe(false);
  });
});
