/**
 * Compare — index.test.ts
 *
 * Covers all 7 acceptance criteria from issue #20.
 *
 * Fixtures:
 *   benchmark/rodada-a.json — Round A baseline
 *   benchmark/rodada-b.json — Round B optimised
 *
 * Expected values (from the issue contract table):
 *   costA            = 0.336902
 *   costB            = 0.270606
 *   costDelta        = -0.066296
 *   fixedOverheadA   = 10439
 *   fixedOverheadB   = 7740
 *   fixedOverheadDelta = -2699
 *   contextTokensA   = 17584
 *   contextTokensB   = 13551
 *   contextTokensDelta = -4033
 *   conversationTokensDelta = -1334
 *   idle tools       = 18/23 → 12/17
 *   skillTokensDelta = -715
 *   assistantTurnsA  = 5
 *   assistantTurnsB  = 6
 *   assistantTurnsDelta = +1
 *   humanInterventionsA = 0
 *   humanInterventionsB = 0
 *   humanInterventionsDelta = 0
 *   projectRulesTokensA = 0
 *   projectRulesTokensB = 121
 *   valid            = true
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { parseSession } from "../parser/index";
import { observe } from "../observe/index";
import { compare } from "./index";
import type { ObserveReport } from "../domain/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function readFixture(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf-8");
}

function observeFixture(relativePath: string): ObserveReport {
  const content = readFixture(relativePath);
  const result = parseSession(content);
  if (!result.ok) {
    throw new Error(`Fixture parse failed (${relativePath}): ${result.error.message}`);
  }
  return observe(result.value);
}

/** Build a minimal synthetic ObserveReport for unit tests. */
function makeReport(overrides: {
  sessionId?: string;
  rootTaskCount?: number;
  cost?: number;
  assistantTurns?: number;
  humanInterventions?: number;
  fixedOverhead?: number;
  contextTokens?: number;
  projectRules?: number;
  allowedPermissions?: Array<"read" | "edit" | "execute" | "todo">;
}): ObserveReport {
  const {
    sessionId = "sess-a",
    rootTaskCount = 1,
    cost = 0.1,
    assistantTurns = 2,
    humanInterventions = 0,
    fixedOverhead = 1000,
    contextTokens = 2000,
    projectRules = 0,
    allowedPermissions = ["read", "execute"],
  } = overrides;

  const tasks = Array.from({ length: rootTaskCount }, (_, i) => ({
    taskId: `task-${i}`,
    parentId: null,
    isSubtask: false,
    title: "[REDACTED]",
    modeId: "default",
    createdAt: 1000000,
    updatedAt: 1001000,
    durationMs: 1000,
    completed: true,
    cost,
    contextTokens,
    context: {
      fixedOverhead,
      reportedTotal: contextTokens,
      conversationTokens: contextTokens - fixedOverhead,
      reportedTotalInconsistent: false,
      breakdown: {
        roleDefinition: 0,
        staticSections: 0,
        skills: 0,
        baseRules: 0,
        projectRules,
        customInstructions: 0,
        environment: 0,
        toolSystemPrompts: 0,
        toolDefinitions: 0,
        mcpToolDefinitions: 0,
      },
      breakdownPct: {
        roleDefinition: 0,
        staticSections: 0,
        skills: 0,
        baseRules: 0,
        projectRules: 0,
        customInstructions: 0,
        environment: 0,
        toolSystemPrompts: 0,
        toolDefinitions: 0,
        mcpToolDefinitions: 0,
      },
      breakdownSumDelta: 0,
      breakdownSumConsistent: true,
      loadedSkills: [],
      maxContextWindow: null,
      pressure: null,
    },
    turns: Array.from({ length: assistantTurns }, (_, j) => ({
      index: j,
      messageId: `msg-${j}`,
      timestamp: 1000000,
      cost: cost / assistantTurns,
      contextTokens,
      contextDelta: null,
      reasoningTokens: 0,
      toolCallIds: [],
      stop: j === assistantTurns - 1,
    })),
    toolCalls: [],
    toolInventory: null,
    externalCommands: [],
    humanInterventions: Array.from({ length: humanInterventions }, (_, k) => ({
      messageId: `hi-${k}`,
      afterTurnIndex: 0,
      timestamp: 1000500,
      content: "[REDACTED]",
    })),
    approval: {
      autoApprovalEnabled: true,
      allowedPermissions,
      approvedCommands: [],
    },
  }));

  return {
    sessionId,
    exportedAt: 1000000,
    workspace: "[REDACTED]",
    tasks,
    totals: {
      taskCount: rootTaskCount,
      subtaskCount: 0,
      cost: cost * rootTaskCount,
      assistantTurns: assistantTurns * rootTaskCount,
      toolCalls: 0,
      erroredToolCalls: 0,
      humanInterventions: humanInterventions * rootTaskCount,
    },
    unavailableMetrics: ["buildFailures"],
    anomalies: [],
  };
}

// ---------------------------------------------------------------------------
// Test 1 — Characterisation against real benchmark fixtures
// ---------------------------------------------------------------------------

describe("compare — characterisation (rodada-a vs rodada-b)", () => {
  it("produces the expected metrics from benchmark fixtures", () => {
    const reportA = observeFixture("benchmark/rodada-a.json");
    const reportB = observeFixture("benchmark/rodada-b.json");

    const result = compare(reportA, reportB);
    const m = result.metrics;

    expect(result.valid).toBe(true);

    // Cost
    expect(m.costA).toBeCloseTo(0.336902, 6);
    expect(m.costB).toBeCloseTo(0.270606, 6);
    expect(m.costDelta).toBeCloseTo(-0.066296, 6);

    // Fixed overhead
    expect(m.fixedOverheadA).toBe(10439);
    expect(m.fixedOverheadB).toBe(7740);
    expect(m.fixedOverheadDelta).toBe(-2699);

    // Context tokens
    expect(m.contextTokensA).toBe(17584);
    expect(m.contextTokensB).toBe(13551);
    expect(m.contextTokensDelta).toBe(-4033);

    // Conversation tokens
    expect(m.conversationTokensA).toBe(7145);
    expect(m.conversationTokensB).toBe(5811);
    expect(m.conversationTokensDelta).toBe(-1334);

    // Tool inventory
    expect(m.availableToolsA).toBe(23);
    expect(m.availableToolsB).toBe(17);
    expect(m.availableToolsDelta).toBe(-6);
    expect(m.idleToolsA).toBe(18);
    expect(m.idleToolsB).toBe(12);
    expect(m.idleToolsDelta).toBe(-6);

    // Skill overhead
    expect(m.skillTokensA).toBe(1541);
    expect(m.skillTokensB).toBe(826);
    expect(m.skillTokensDelta).toBe(-715);

    // Assistant turns
    expect(m.assistantTurnsA).toBe(5);
    expect(m.assistantTurnsB).toBe(6);
    expect(m.assistantTurnsDelta).toBe(1);

    // Human interventions
    expect(m.humanInterventionsA).toBe(0);
    expect(m.humanInterventionsB).toBe(0);
    expect(m.humanInterventionsDelta).toBe(0);

    // Errors, commands and duration
    expect(m.erroredToolCallsA).toBe(0);
    expect(m.erroredToolCallsB).toBe(0);
    expect(m.erroredToolCallsDelta).toBe(0);
    expect(m.externalCommandsA).toBe(3);
    expect(m.externalCommandsB).toBe(4);
    expect(m.externalCommandsDelta).toBe(1);
    expect(m.durationMsA).toBe(reportA.tasks[0].durationMs);
    expect(m.durationMsB).toBe(reportB.tasks[0].durationMs);
    expect(m.durationMsDelta).toBe(
      reportB.tasks[0].durationMs - reportA.tasks[0].durationMs
    );

    // Project rules tokens
    expect(m.projectRulesTokensA).toBe(0);
    expect(m.projectRulesTokensB).toBe(121);
    expect(m.projectRulesTokensDelta).toBe(121);
  });
});

// ---------------------------------------------------------------------------
// Test 2 — valid: false by permission difference
// ---------------------------------------------------------------------------

describe("compare — validation: permission set mismatch", () => {
  it("produces valid:false with invalidReason when allowedPermissions differ", () => {
    const reportA = makeReport({ allowedPermissions: ["read", "execute"] });
    const reportB = makeReport({ allowedPermissions: ["read", "edit", "execute"] });

    const result = compare(reportA, reportB);

    expect(result.valid).toBe(false);
    expect(result.invalidReason).toBeTruthy();
    expect(result.invalidReason).toContain("allowedPermissions");
  });
});

// ---------------------------------------------------------------------------
// Test 3 — permission order does not invalidate
// ---------------------------------------------------------------------------

describe("compare — validation: permission order is irrelevant", () => {
  it("keeps valid:true when same permissions appear in different order", () => {
    const reportA = makeReport({ allowedPermissions: ["read", "todo", "execute"] });
    const reportB = makeReport({ allowedPermissions: ["read", "execute", "todo"] });

    const result = compare(reportA, reportB);

    expect(result.valid).toBe(true);
    expect(result.invalidReason).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Test 4 — no rounding
// ---------------------------------------------------------------------------

describe("compare — no rounding on cost delta", () => {
  it("preserves IEEE 754 precision on costDelta", () => {
    const costA = 0.336902;
    const costB = 0.270606;
    const reportA = makeReport({ cost: costA });
    const reportB = makeReport({ cost: costB });

    const result = compare(reportA, reportB);

    // The delta must equal the exact floating-point subtraction — no rounding applied.
    expect(result.metrics.costDelta).toBe(costB - costA);
    expect(result.metrics.costDelta).not.toBe(Math.round((costB - costA) * 1e6) / 1e6);
  });
});

// ---------------------------------------------------------------------------
// Test 5 — regression is reported (positive delta)
// ---------------------------------------------------------------------------

describe("compare — regression reporting", () => {
  it("reports a positive assistantTurnsDelta when B has more turns than A", () => {
    const reportA = makeReport({ assistantTurns: 5 });
    const reportB = makeReport({ assistantTurns: 6 });

    const result = compare(reportA, reportB);

    expect(result.metrics.assistantTurnsDelta).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Test 6 — buildFailures stays absent
// ---------------------------------------------------------------------------

describe("compare — buildFailures is absent", () => {
  it("never fills buildFailures* fields — they must be absent", () => {
    const reportA = makeReport({});
    const reportB = makeReport({});

    const result = compare(reportA, reportB);
    const m = result.metrics;

    expect(m.buildFailuresA).toBeUndefined();
    expect(m.buildFailuresB).toBeUndefined();
    expect(m.buildFailuresDelta).toBeUndefined();
  });

  it("keeps inventory unavailable when availableTools was not exported", () => {
    const result = compare(makeReport({}), makeReport({ sessionId: "sess-b" }));
    const metrics = result.metrics;

    expect(metrics.availableToolsA).toBeUndefined();
    expect(metrics.availableToolsB).toBeUndefined();
    expect(metrics.availableToolsDelta).toBeUndefined();
    expect(metrics.idleToolsA).toBeUndefined();
    expect(metrics.idleToolsB).toBeUndefined();
    expect(metrics.idleToolsDelta).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Test 7 — denominator zero does not produce Infinity or NaN
// ---------------------------------------------------------------------------

describe("compare — denominator-zero safety", () => {
  it("does not produce Infinity or NaN when cost is 0", () => {
    const reportA = makeReport({ cost: 0 });
    const reportB = makeReport({ cost: 0 });

    const result = compare(reportA, reportB);
    const m = result.metrics;

    expect(Number.isFinite(m.costDelta)).toBe(true);
    expect(Number.isNaN(m.costDelta)).toBe(false);
    expect(Number.isFinite(m.contextTokensDelta)).toBe(true);
    expect(Number.isFinite(m.fixedOverheadDelta)).toBe(true);
  });

  it("does not produce Infinity or NaN when contextTokens is 0", () => {
    const reportA = makeReport({ contextTokens: 0, fixedOverhead: 0 });
    const reportB = makeReport({ contextTokens: 0, fixedOverhead: 0 });

    const result = compare(reportA, reportB);
    const m = result.metrics;

    expect(Number.isFinite(m.contextTokensDelta)).toBe(true);
    expect(Number.isFinite(m.fixedOverheadDelta)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Test 8 — missing context breakdown returns null (absence ≠ zero)
// ---------------------------------------------------------------------------

describe("compare — missing contextWindowBreakdown (absence is not zero)", () => {
  it("returns null for fixedOverheadA, fixedOverheadB and fixedOverheadDelta when both reports lack breakdown", () => {
    const baseA = makeReport({ sessionId: "sess-a" });
    const baseB = makeReport({ sessionId: "sess-b" });
    const reportA: ObserveReport = {
      ...baseA,
      tasks: baseA.tasks.map((t) => ({ ...t, context: null })),
    };
    const reportB: ObserveReport = {
      ...baseB,
      tasks: baseB.tasks.map((t) => ({ ...t, context: null })),
    };

    const result = compare(reportA, reportB);
    expect(result.metrics.fixedOverheadA).toBeNull();
    expect(result.metrics.fixedOverheadB).toBeNull();
    expect(result.metrics.fixedOverheadDelta).toBeNull();
  });

  it("returns null for fixedOverheadDelta when only one round lacks breakdown", () => {
    const reportA = makeReport({ sessionId: "sess-a", fixedOverhead: 5000 });
    const baseB = makeReport({ sessionId: "sess-b" });
    const reportB: ObserveReport = {
      ...baseB,
      tasks: baseB.tasks.map((t) => ({ ...t, context: null })),
    };

    const result = compare(reportA, reportB);
    expect(result.metrics.fixedOverheadA).toBe(5000);
    expect(result.metrics.fixedOverheadB).toBeNull();
    expect(result.metrics.fixedOverheadDelta).toBeNull();
  });
});

it("attributes Skills only for complete rounds with explicitly empty lists", () => {
  const a = makeReport({ rootTaskCount: 2 });
  const b = structuredClone(a);
  b.tasks[0].context!.breakdown.skills = 4;
  for (const list of [null, ["one"]]) {
    a.tasks[1].context!.loadedSkills = list;
    const forward = compare(a, b).metrics;
    expect(forward).not.toHaveProperty("skillTokensA");
    expect(forward.skillTokensB).toBe(4);
    expect(forward).not.toHaveProperty("skillTokensDelta");
    const reverse = compare(b, a).metrics;
    expect(reverse.skillTokensA).toBe(4);
    expect(reverse).not.toHaveProperty("skillTokensB");
  }
  a.tasks[1].context!.loadedSkills = [];
  a.tasks.push({ ...a.tasks[0], taskId: "child", parentId: "task-0", isSubtask: true, context: null });
  expect(compare(a, b).metrics).toMatchObject({ skillTokensA: 0, skillTokensDelta: 4 });
});

describe("incomplete root coverage", () => {
  it.each([0, 2])("never substitutes partial sums with %i roots", (rootTaskCount) => {
    const a = makeReport({ rootTaskCount, projectRules: 7 });
    const b = makeReport({ rootTaskCount: 2, projectRules: 4 });
    if (rootTaskCount) a.tasks[1].context = null;
    const { metrics } = compare(a, b);
    expect(metrics).toMatchObject({
      fixedOverheadA: null, fixedOverheadB: 2000, fixedOverheadDelta: null,
      conversationTokensA: null, conversationTokensB: 2000, conversationTokensDelta: null,
      projectRulesTokensB: 8, skillTokensB: 0, contextTokensA: rootTaskCount * 2000,
      costA: a.totals.cost,
    });
    for (const key of ["projectRulesTokensA", "projectRulesTokensDelta", "skillTokensA", "skillTokensDelta"]) {
      expect(metrics).not.toHaveProperty(key);
    }
    const reverse = compare(b, a).metrics;
    expect(reverse.conversationTokensB).toBeNull();
    expect(reverse).not.toHaveProperty("projectRulesTokensB");
  });

  it("does not certify missing approvals as empty sets", () => {
    const a = makeReport({ allowedPermissions: [] });
    const b = makeReport({ allowedPermissions: [] });
    expect(compare(a, b).valid).toBe(true);
    a.tasks[0].approval = null;
    for (const result of [compare(a, b), compare(b, a), compare(a, a)]) {
      expect(result.valid).toBe(false);
      expect(result.invalidReason).toMatch(/cannot verify allowedPermissions/i);
      expect(result.metrics.fixedOverheadDelta).toBe(0);
    }
    expect(compare(a, makeReport({ rootTaskCount: 2 })).invalidReason).toMatch(/count differs/);
  });

  it("uses the last available approval, ignoring subtasks and stripped roots", () => {
    const a = makeReport({ rootTaskCount: 3 });
    const b = structuredClone(a);
    a.tasks[1].approval!.allowedPermissions = [];
    a.tasks[2].approval = null;
    a.tasks.push({ ...b.tasks[2], parentId: "task-1", isSubtask: true });
    expect(compare(a, b).valid).toBe(false);
    b.tasks[2].approval!.allowedPermissions = [];
    expect(compare(a, b).valid).toBe(true);
  });
});
