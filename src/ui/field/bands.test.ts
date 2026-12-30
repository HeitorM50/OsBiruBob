import { describe, expect, it } from "vitest";
import sample from "../../../fixtures/sample-export.json?raw";
import second from "../../../benchmark/rodada-b.json?raw";
import { compare } from "../../compare";
import { analyzeExport } from "../analysis";
import {
  MAX_NEEDLES, SLOT, contextBands, countNeedles, matchRounds, mergeBands, needleCounts,
  tokensPerNeedle, totalTokens, type Count,
} from "./bands";
import { FIRST_RUN, SECOND_RUN } from "./example";

function load(raw: string) {
  const result = analyzeExport(raw, "x.json", "demo");
  if (!result.ok) throw new Error(result.error.message);
  const task = result.value.report.tasks[0];
  if (!task.context) throw new Error("no context");
  return { ...result.value, context: task.context };
}

describe("contextBands", () => {
  const a = load(sample);
  const b = load(second);

  it("covers the whole reported context", () => {
    expect(totalTokens(contextBands(a.context, a.diagnosis.findings))).toBeCloseTo(17_584, 6);
    expect(totalTokens(contextBands(b.context, b.diagnosis.findings))).toBeCloseTo(13_551, 6);
  });

  it("matches the figures shown on the opening page", () => {
    expect(needleCounts(contextBands(a.context, a.diagnosis.findings), 1)).toEqual(FIRST_RUN);
    const merged = (list: readonly Count[]) => {
      const get = (slot: number) => list.find(([s]) => s === slot)?.[1] ?? 0;
      return [SLOT.talk, SLOT.rules, SLOT.other, SLOT.skills, SLOT.prompts].map(get)
        .concat(get(SLOT.idle) + get(SLOT.tools));
    };
    expect(merged(SECOND_RUN)).toEqual(merged(needleCounts(contextBands(b.context, b.diagnosis.findings), 1)));
    const { metrics } = compare(a.report, b.report);
    expect(metrics.costDelta! / metrics.costA!).toBeCloseTo(-0.197, 3);
    expect(metrics.fixedOverheadDelta! / metrics.fixedOverheadA!).toBeCloseTo(-0.259, 3);
    expect(metrics.assistantTurnsDelta).toBe(1);
    expect(Math.round(metrics.durationMsDelta! / 1000)).toBe(12 * 60 + 52);
  });

  it("marks only what a finding points at", () => {
    const waste = contextBands(a.context, a.diagnosis.findings).filter((band) => band.waste);
    expect(waste.map((band) => band.slot)).toEqual([SLOT.skills, SLOT.idle]);
    expect(contextBands(a.context, []).some((band) => band.waste)).toBe(false);
  });
});

it("adds up the tasks of one session", () => {
  const { context, diagnosis } = load(sample);
  const one = contextBands(context, diagnosis.findings);
  const two = mergeBands([one, one]);
  expect(two.map((band) => band.slot)).toEqual(one.map((band) => band.slot));
  expect(totalTokens(two)).toBeCloseTo(35_168, 6);
});

describe("needles", () => {
  it("groups tokens when a session is too long for one needle each", () => {
    expect(tokensPerNeedle(17_584)).toBe(1);
    expect(tokensPerNeedle(MAX_NEEDLES + 1)).toBe(2);
    expect(tokensPerNeedle(180_000)).toBe(9);
  });

  it("gives every needle its own place between rounds", () => {
    const { place, left } = matchRounds(FIRST_RUN, SECOND_RUN);
    expect(left).toBe(17_584 - 13_551);
    expect(new Set(place).size).toBe(countNeedles(FIRST_RUN));
    expect(Math.min(...place)).toBe(0);
  });

  it("adds needles when the second round is longer", () => {
    const { place, left } = matchRounds([[SLOT.talk, 2]], [[SLOT.talk, 3], [SLOT.rules, 2]]);
    expect(left).toBe(0);
    expect([...place].sort()).toEqual([0, 1, 2, 3, 4]);
  });
});
