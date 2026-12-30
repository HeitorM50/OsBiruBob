/**
 * Diagnose — Hindsight
 *
 * Responsibility: convert signals from ObserveReport into explainable Finding[].
 * Each detector is a pure function: (ObserveReport) => Finding[].
 *
 * Allowed imports: src/domain/types.ts, src/observe/index.ts.
 * Forbidden imports: prescribe, compare, CLI/UI.
 */

import type { FullDiagnosis, Finding, ObserveReport } from "../domain/types";
import { loadMcpCatalog, loadToolCatalog } from "../catalog";
import { detectUnusedTools } from "./detectors/unused-tool";
import { detectProjectRulesAbsent } from "./project-rules-absent";
import { detectRetryAfterError } from "./retry-after-error";
import { detectRedundantReads } from "./redundant-read";
import { detectSkillOverheadWithStatus } from "./skill-overhead";
import { detectHumanIntervention } from "./human-intervention";
import { detectMcpCandidates } from "./mcp-candidate";

export interface DiagnoseCatalogOverrides {
  mcp?: unknown;
  tools?: unknown;
}

/**
 * Run all registered detectors with the bundled recommendation catalogs.
 * Catalog failures suppress only their related findings and are recorded in
 * unavailableMetrics.
 */
export function diagnoseWithCatalogs(
  report: ObserveReport,
  overrides: DiagnoseCatalogOverrides = {}
): FullDiagnosis {
  const findings = [
    ...detectProjectRulesAbsent(report),
    ...detectRetryAfterError(report),
    ...detectRedundantReads(report),
  ];
  const skills = detectSkillOverheadWithStatus(report);
  const { unavailableMetrics, blockers } = skills;
  findings.push(...skills.findings, ...detectHumanIntervention(report));

  const mcpCatalog = Object.prototype.hasOwnProperty.call(overrides, "mcp")
    ? loadMcpCatalog(overrides.mcp)
    : loadMcpCatalog();
  if (mcpCatalog.ok) {
    const mcpResult = detectMcpCandidates(report, mcpCatalog.entries);
    findings.push(...mcpResult.findings);
    unavailableMetrics.push(...mcpResult.unavailableMetrics);
  } else {
    unavailableMetrics.push(mcpCatalog.reason);
  }

  const toolCatalog = Object.prototype.hasOwnProperty.call(overrides, "tools")
    ? loadToolCatalog(overrides.tools)
    : loadToolCatalog();
  if (toolCatalog.ok) {
    findings.push(...detectUnusedTools(report, toolCatalog.entries));
  } else {
    unavailableMetrics.push(toolCatalog.reason);
  }

  for (const { taskId, isSubtask, parentId, context, toolInventory } of report.tasks) {
    if (isSubtask || parentId !== null) continue;
    if (context === null) {
      blockers.push({ taskId, kind: "project-rules-absent", reason: "context" });
    }
    if (toolInventory === null || !toolCatalog.ok) {
      blockers.push({
        taskId,
        kind: "unused-tool",
        reason: toolInventory === null ? "toolInventory" : "toolCatalog",
      });
    }
    if (!mcpCatalog.ok) {
      blockers.push({ taskId, kind: "mcp-candidate", reason: "mcpCatalog" });
    }
  }
  return { findings, unavailableMetrics, blockers };
}

/** Backward-compatible finding-only diagnostic pipeline. */
export function diagnose(
  report: ObserveReport,
  overrides: DiagnoseCatalogOverrides = {}
): Finding[] {
  return diagnoseWithCatalogs(report, overrides).findings;
}

export { detectUnusedTools };
export { detectProjectRulesAbsent } from "./project-rules-absent";
export { detectRetryAfterError } from "./retry-after-error";
export { detectRedundantReads } from "./redundant-read";
export { detectSkillOverhead } from "./skill-overhead";
export {
  detectMcpCandidates,
  MCP_CATALOG_ABSENT,
  MCP_CATALOG_INVALID,
} from "./mcp-candidate";
export { detectHumanIntervention } from "./human-intervention";
