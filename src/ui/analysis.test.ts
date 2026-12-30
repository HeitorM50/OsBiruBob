import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { toPublicReport } from "../observe/public-report";
import { prescribeOverheadReduction } from "../prescribe/overhead";
import { diagnoseWithCatalogs } from "../diagnose";
import { analyzeExport, analyzeFile } from "./analysis";

const baseline = readFileSync(resolve(__dirname, "../../fixtures/sample-export.json"), "utf8");

describe("analyzeExport", () => {
  it("runs parse, observe and diagnose over the real baseline", () => {
    const result = analyzeExport(baseline, "baseline.json", "demo");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.fileName).toBe("baseline.json");
    expect(result.value.source).toBe("demo");
    expect(result.value.report.totals).toMatchObject({ taskCount: 1, assistantTurns: 5, cost: 0.336902 });
    expect(result.value.diagnosis.findings.map((finding) => finding.kind)).toEqual([
      "project-rules-absent",
      "skill-overhead",
      "mcp-candidate",
      "unused-tool",
    ]);
  });

  it.each([
    ["", "empty-file"],
    ["{", "invalid-json"],
    [JSON.stringify({ name: "hindsight" }), "not-bob-export"],
  ] as const)("returns a controlled error for %j", (raw, code) => {
    const result = analyzeExport(raw, "input.json", "file");
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error.code).toBe(code);
    expect(result.error.message).not.toContain("SyntaxError");
    expect(result.error.message).not.toContain("at JSON.parse");
  });
});

describe("Skill evidence from an export", () => {
  function analyze(list: unknown, cost: number, missingContext = false) {
    const raw = JSON.parse(baseline) as {
      tasks: { task: { costs: { contextWindowBreakdown?: {
        loadedSkills?: unknown;
        breakdown: { skills: number };
      } } } }[];
    };
    const costs = raw.tasks[0].task.costs;
    costs.contextWindowBreakdown!.loadedSkills = list;
    costs.contextWindowBreakdown!.breakdown.skills = cost;
    if (missingContext) delete costs.contextWindowBreakdown;
    const result = analyzeExport(JSON.stringify(raw), "input.json", "file");
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  it.each([1541, 0])("preserves omitted list with %i measured tokens", (cost) => {
    const { report, diagnosis } = analyze(undefined, cost);
    const { taskId, context } = report.tasks[0];
    expect(context?.loadedSkills).toBeNull();
    expect(context?.breakdown.skills).toBe(cost);
    expect(toPublicReport(report).tasks[0].context?.loadedSkills).toBeNull();
    expect(report.unavailableMetrics.filter((m) => m.includes(".context"))).toEqual([
      `tasks[${taskId}].context.loadedSkills`,
    ]);
    expect(diagnosis.unavailableMetrics).toContain(
      `skill-overhead: loadedSkills unavailable for task ${taskId}`
    );
    expect(diagnosis.blockers).toEqual([{ taskId, kind: "skill-overhead", reason: "loadedSkills" }]);
    expect(diagnosis.findings.some(f => f.kind === "skill-overhead")).toBe(false);
    expect(prescribeOverheadReduction(diagnosis.findings).some(p => p.kind === "disable-skill")).toBe(false);
  });

  it("reports only the missing parent and blocks both context detectors", () => {
    const { report, diagnosis } = analyze(undefined, 0, true);
    const { taskId } = report.tasks[0];
    expect(report.unavailableMetrics.filter(m => m.includes(".context"))).toEqual([`tasks[${taskId}].context`]);
    expect(diagnosis.blockers).toEqual(expect.arrayContaining([
      { taskId, kind: "skill-overhead", reason: "context" },
      { taskId, kind: "project-rules-absent", reason: "context" },
    ]));
  });

  it.each([
    { list: [], cost: 0, names: [] },
    { list: ["one", { name: "two", tokens: 2 }], cost: 5, names: ["one", "two"] },
  ])("evaluates explicit lists at $cost without false findings", ({ list, cost, names }) => {
    const { report, diagnosis } = analyze(list, cost);
    expect(report.tasks[0].context?.loadedSkills).toEqual(names);
    expect(diagnosis.blockers).toEqual([]);
    expect(diagnosis.findings.some(f => f.kind === "skill-overhead")).toBe(false);
  });

  it.each([null, false])("reports catalog failures per root only (%s)", (catalog) => {
    const { report } = analyze([], 1);
    const task = report.tasks[0];
    report.tasks.push({ ...task, taskId: "child", parentId: task.taskId, isSubtask: true, context: null });
    const { blockers, unavailableMetrics } = diagnoseWithCatalogs(report, { tools: catalog, mcp: catalog });
    expect(unavailableMetrics).toHaveLength(2);
    expect(blockers).toEqual(expect.arrayContaining([
      { taskId: task.taskId, kind: "unused-tool", reason: "toolCatalog" },
      { taskId: task.taskId, kind: "mcp-candidate", reason: "mcpCatalog" },
    ]));
    expect(blockers).toHaveLength(2);
    task.toolInventory = null;
    expect(diagnoseWithCatalogs(report, { tools: catalog }).blockers).toEqual([
      { taskId: task.taskId, kind: "unused-tool", reason: "toolInventory" },
    ]);
  });
});

it.each([
  ["", "empty-file"], ["{", "invalid-json"], ['{"name":"x"}', "not-bob-export"],
])("names the rejected upload and its cause for %j", async (raw, code) => {
  const result = await analyzeFile(new File([raw], "round-b.json"), f => f.text());
  expect(result).toMatchObject({ ok: false, error: { fileName: "round-b.json", code } });
  expect(await analyzeFile(new File(["{"], "private.jsonl"), f => f.text())).toMatchObject({ error: { fileName: "Local file" } });
});
