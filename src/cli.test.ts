import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { formatReport, runObserve } from "./cli";

describe("CLI tool cost", () => {
  it.each([null, 0])("distinguishes missing cost from zero (%s)", (cost) => {
    const raw = JSON.parse(readFileSync("fixtures/sample-export.json", "utf8")) as {
      tasks: { task: { costs: { contextWindowBreakdown?: {
        breakdown: { toolDefinitions: number };
      } } } }[];
    };
    const costs = raw.tasks[0].task.costs;
    if (cost === null) delete costs.contextWindowBreakdown;
    else costs.contextWindowBreakdown!.breakdown.toolDefinitions = cost;
    const result = runObserve(JSON.stringify(raw));
    if (!result.ok) throw new Error(result.message);
    const text = formatReport(result.report);
    expect(text).toContain(cost === null ? "Tool defs  unavailable" : "Tool defs  0 tokens");
    expect(text.includes("Est. tokens/tool")).toBe(cost !== null);
  });
});
