/** Filesystem and terminal boundary. All transcript analysis is shared with the browser. */
import { createReadStream } from "node:fs";
import { lstat, opendir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readSession, describeError } from "./transcripts";
import { InputError, chunkSize, type Reader } from "./parser/framing";
import { Scan } from "./aggregate";
import { parseSession } from "./parser/index";
import { observe } from "./observe/index";
import { toPublicReport } from "./observe/public-report";
import { diagnoseWithCatalogs } from "./diagnose/index";
import { displayToolName } from "./domain/identifier";
import { compare } from "./compare/index";
import type { ObserveReport, Comparison } from "./domain/types";

const help = `Hindsight — offline session analysis
  --input <file> [--json]    Bob JSON, Claude Code or Codex JSONL
  --folder <dir> [--folder <dir> ...] [--json]
                             Recursively summarize designated JSONL session directories
  --demo [--json]            Built-in IBM Bob example
  --compare <a> <b>          Compare two IBM Bob exports
  --help                     Show this help

Partial or unusable results exit 1. Folder results omit paths and per-session evidence.
`;

function parseArgs(args: string[]) {
  const folders: string[] = [];
  const inputs: string[] = [];
  let compare = false, demo = false, json = false;
  for (let i = 0; i < args.length; i++) {
    const next = () => {
      const value = args[++i];
      if (!value || value.startsWith("--")) throw new Error();
      return value;
    };
    switch (args[i]) {
      case "--json": json = true; break;
      case "--demo":
        // The existing npm demo passes the sample as both --input and --demo.
        if (demo || compare || (inputs.length && inputs[0] !== "fixtures/sample-export.json")) throw new Error();
        demo = true;
        inputs[0] = join(process.cwd(), "fixtures", "sample-export.json");
        break;
      case "--folder": folders.push(next()); break;
      case "--compare":
        if (inputs.length) throw new Error();
        compare = true;
        inputs.push(next(), next());
        break;
      case "--input":
        if (compare || inputs.length) throw new Error();
        inputs[0] = next();
        break;
      default: throw new Error();
    }
  }
  if (!!folders.length === !!inputs.length || compare && json) throw new Error();
  return { inputs, folders, compare, json };
}

/**
 * Format the ObserveReport as a human-readable CLI summary.
 * No sensitive fields (message content, tool arguments, task title, paths) are
 * included in the output.
 */
export function formatReport(report: ObserveReport): string {
  const lines: string[] = [];
  const diagnosis = diagnoseWithCatalogs(report);

  lines.push("");
  lines.push("┌─ Hindsight — ObserveReport ──────────────────────────────────┐");

  // Session overview
  lines.push("");
  lines.push(`  Session     ${report.sessionId.slice(0, 12)}…`);
  lines.push(`  Workspace   [REDACTED]`);
  lines.push(`  Tasks       ${report.totals.taskCount} root  /  ${report.totals.subtaskCount} subtask(s)`);

  // Totals
  lines.push("");
  lines.push("  ── Totals (root tasks only) ──────────────────────────────────");
  lines.push(`  Cost                 $${report.totals.cost.toFixed(6)}`);
  lines.push(`  Assistant turns      ${report.totals.assistantTurns}`);
  lines.push(`  Tool calls           ${report.totals.toolCalls}`);
  lines.push(`  Errored tool calls   ${report.totals.erroredToolCalls}`);
  lines.push(`  Human interventions  ${report.totals.humanInterventions}`);
  lines.push(`  Diagnostic findings  ${diagnosis.findings.length}`);

  // Per-task detail
  for (const task of report.tasks) {
    const prefix = task.isSubtask ? "[subtask] " : "";
    lines.push("");
    lines.push(`  ── Task ${prefix}${task.taskId.slice(0, 12)}… ─────────────────────────────────`);
    lines.push(`  Mode      ${task.modeId}`);
    lines.push(`  Duration  ${(task.durationMs / 1000).toFixed(1)}s`);
    lines.push(`  Completed ${task.completed ? "yes ✓" : "no"}`);
    lines.push(`  Cost      $${task.cost.toFixed(6)}`);
    lines.push("");
    lines.push("  Context window:");
    const ctx = task.context;
    if (ctx === null) {
      lines.push(`    unavailable  (no breakdown in export — task is completed)`);
    } else {
      lines.push(`    Fixed overhead      ${ctx.fixedOverhead.toLocaleString()} tokens`);
      lines.push(`    Conversation        ${ctx.conversationTokens.toLocaleString()} tokens`);
      lines.push(`    Reported total      ${ctx.reportedTotal.toLocaleString()} tokens`);
      if (ctx.pressure !== null) {
        lines.push(`    Pressure            ${(ctx.pressure * 100).toFixed(1)}%`);
      } else {
        lines.push(`    Pressure            null  (no maxContextWindow configured)`);
      }
    }
    lines.push("");
    lines.push("  Tool inventory:");
    if (task.toolInventory === null) {
      lines.push(`    (unavailable — availableTools absent from export)`);
    } else {
      const inv = task.toolInventory;
      const idleRatioPct = inv.idleRatio !== null ? `${(inv.idleRatio * 100).toFixed(1)}%` : "n/a";
      lines.push(`    Available  ${inv.available.length}`);
      lines.push(`    Used       ${inv.used.length}  (${inv.used.map(displayToolName).join(", ")})`);
      lines.push(`    Idle       ${inv.idle.length}  (idle ratio: ${idleRatioPct})`);
      lines.push(inv.toolDefinitionTokens === null
        ? "    Tool defs  unavailable"
        : `    Tool defs  ${inv.toolDefinitionTokens} tokens`);
      if (inv.estimatedTokensPerTool !== null) {
        lines.push(`    Est. tokens/tool  ${inv.estimatedTokensPerTool} (estimate)`);
      }
    }
    if (task.externalCommands.length > 0) {
      lines.push("");
      lines.push(`  External commands (${task.externalCommands.length}):`);
      for (const cmd of task.externalCommands) {
        lines.push(`    [turn ${cmd.turnIndex}] ${cmd.binaries.join(", ")}${cmd.isHttp ? "  [http]" : ""}`);
      }
    }
    if (task.isSubtask) {
      lines.push(`  (subtask — excluded from totals)`);
    }
  }

  // Unavailable metrics
  lines.push("");
  lines.push("  ── Unavailable metrics ───────────────────────────────────────");
  lines.push(`  ${report.unavailableMetrics.join(", ")}`);
  if (diagnosis.unavailableMetrics.length > 0) {
    lines.push(`  ${diagnosis.unavailableMetrics.join(", ")}`);
  }

  // Anomalies
  if (report.anomalies.length > 0) {
    lines.push("");
    lines.push(`  ── Anomalies (${report.anomalies.length}) ──────────────────────────────────────`);
    for (const a of report.anomalies) {
      lines.push(`  [${a.kind}] ${a.detail}`);
    }
  }

  lines.push("");
  lines.push("└──────────────────────────────────────────────────────────────┘");
  lines.push("");

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// runObserve — pure orchestration (no Node APIs — testable without fs)
// ---------------------------------------------------------------------------

/**
 * Pure orchestration: takes raw export content (string) and returns
 * { ok: true, report } or { ok: false, message }.
 *
 * No file system access. Browser-safe. Can be called identically in Node and
 * browser (src/ui/).
 */
export function runObserve(
  content: string,
  maxContextWindow: number | null = null
): { ok: true; report: ObserveReport } | { ok: false; message: string } {
  const parseResult = parseSession(content);
  if (!parseResult.ok) {
    return {
      ok: false,
      message: `Parse failed: ${parseResult.error.message}`,
    };
  }
  const report = observe(parseResult.value, maxContextWindow);
  return { ok: true, report };
}

// ---------------------------------------------------------------------------
// formatComparison — human-readable delta table
// ---------------------------------------------------------------------------

/**
 * Format a Comparison as a human-readable CLI table.
 * Sensitive data (session IDs are not content — they are safe to show truncated).
 */
function formatComparison(cmp: Comparison): string {
  const lines: string[] = [];
  const m = cmp.metrics;

  lines.push("");
  lines.push("┌─ Hindsight — Comparison ─────────────────────────────────────┐");
  lines.push("");
  lines.push(`  Session A   ${cmp.sessionIdA.slice(0, 12)}…`);
  lines.push(`  Session B   ${cmp.sessionIdB.slice(0, 12)}…`);
  lines.push(`  Valid       ${cmp.valid ? "yes ✓" : `no — ${cmp.invalidReason ?? "unknown reason"}`}`);

  lines.push("");
  lines.push("  ── Calculated metrics ────────────────────────────────────────");

  const sign = (n: number): string => (n > 0 ? `+${n}` : String(n));
  const signF = (n: number, decimals: number): string =>
    (n > 0 ? "+" : "") + n.toFixed(decimals);

  lines.push(`  ${"Metric".padEnd(28)} ${"Round A".padStart(12)} ${"Round B".padStart(12)} ${"Delta".padStart(12)}`);
  lines.push(`  ${"─".repeat(28)} ${"─".repeat(12)} ${"─".repeat(12)} ${"─".repeat(12)}`);
  lines.push(
    `  ${"Cost (USD)".padEnd(28)} ${`$${m.costA.toFixed(6)}`.padStart(12)} ${`$${m.costB.toFixed(6)}`.padStart(12)} ${signF(m.costDelta, 6).padStart(12)}`
  );
  lines.push(
    `  ${"Fixed overhead (tokens)".padEnd(28)} ${(m.fixedOverheadA !== null ? String(m.fixedOverheadA) : "n/a").padStart(12)} ${(m.fixedOverheadB !== null ? String(m.fixedOverheadB) : "n/a").padStart(12)} ${(m.fixedOverheadDelta !== null ? sign(m.fixedOverheadDelta) : "n/a").padStart(12)}`
  );
  lines.push(
    `  ${"Context tokens".padEnd(28)} ${String(m.contextTokensA).padStart(12)} ${String(m.contextTokensB).padStart(12)} ${sign(m.contextTokensDelta).padStart(12)}`
  );
  lines.push(
    `  ${"Assistant turns".padEnd(28)} ${String(m.assistantTurnsA).padStart(12)} ${String(m.assistantTurnsB).padStart(12)} ${sign(m.assistantTurnsDelta).padStart(12)}`
  );
  lines.push(
    `  ${"Human interventions".padEnd(28)} ${String(m.humanInterventionsA).padStart(12)} ${String(m.humanInterventionsB).padStart(12)} ${sign(m.humanInterventionsDelta).padStart(12)}`
  );

  if (m.projectRulesTokensA !== undefined || m.projectRulesTokensB !== undefined) {
    const a = m.projectRulesTokensA !== undefined ? String(m.projectRulesTokensA) : "n/a";
    const b = m.projectRulesTokensB !== undefined ? String(m.projectRulesTokensB) : "n/a";
    lines.push(
      `  ${"Project rules (tokens)".padEnd(28)} ${a.padStart(12)} ${b.padStart(12)} ${"—".padStart(12)}`
    );
  }

  lines.push("");
  lines.push("  ── Metrics unavailable in export ─────────────────────────────");
  lines.push("  build failures          not derivable from export — set manually");

  lines.push("");
  lines.push("└──────────────────────────────────────────────────────────────┘");
  lines.push("");

  return lines.join("\n");
}


function reader(file: string) {
  return () => createReadStream(file, { highWaterMark: chunkSize });
}

async function single(file: string) {
  // The user named this file, so follow links. Only folder scans skip them.
  const info = await stat(file);
  if (info.isDirectory()) throw new InputError("unreadable");
  let read: Reader = reader(file);
  if (!info.isFile()) {
    // A pipe can be read only once, while the Bob probe needs a second pass.
    const data = await readFile(file);
    read = async function* () { yield data; };
  }
  const session = await readSession(read);
  if (session.source !== "bob" && resolve(file).split(/[\\/]/).includes("subagents")) throw new InputError("child");
  return session;
}

const sensitiveName = /(?:^|[_.-])(?:credentials?|secrets?|passwords?|tokens?|private.keys?|api.keys?)(?:[_.-]|$)/i;
const protectedDirectory = /^\.(?:ssh|aws|gnupg|config|env|password-store)(?:\.|$)/i;

async function scanFolders(roots: string[]) {
  const scan = new Scan();
  try {
    for (const root of roots) {
      const path = resolve(root);
      scan.budget.add(path);
      const pending = [path];
      while (pending.length) {
        const current = pending.pop()!;
        try {
          const stat = await lstat(current);
          if (stat.isSymbolicLink()) {
            scan.files.links++;
            if (current === path) scan.files.rejected++;
            continue;
          }
          if (current === path && (!stat.isDirectory() ||
            path.split(/[\\/]/).some(part => protectedDirectory.test(part)))) {
            scan.files.rejected++;
            continue;
          }
          if (stat.isDirectory()) {
            if (current.split(/[\\/]/).includes("subagents")) { scan.files.skippedDirectories++; continue; }
            const entries: string[] = [];
            for await (const entry of await opendir(current)) {
              const name = entry.name;
              scan.budget.add(name);
              if (name.startsWith(".")) continue;
              if (entry.isSymbolicLink()) { scan.files.links++; continue; }
              if (entry.isDirectory() && name === "subagents") { scan.files.skippedDirectories++; continue; }
              if (!entry.isDirectory() && !(entry.isFile() && /\.jsonl$/i.test(name))) continue;
              // Session folders are named after projects, such as design-tokens.
              // Only file names can suggest stored credentials.
              if (entry.isFile() && sensitiveName.test(name)) { scan.files.protected++; continue; }
              const child = join(current, name);
              scan.budget.add(child, 0);
              entries.push(child);
            }
            entries.sort().reverse();
            for (const child of entries) pending.push(child);
            continue;
          }
          if (!stat.isFile()) continue;
        } catch (err) {
          if (err instanceof InputError) throw err;
          scan.files.unreadable++;
          continue;
        }
        const result = await readSession(reader(current), false).catch(err => {
          scan.reject(err);
          return null;
        });
        if (result && result.source !== "bob") scan.fold(result.session, result.report);
      }
    }
  } catch (err) {
    if (!(err instanceof InputError) || err.code !== "limit") throw err;
    scan.exhausted = true;
  }
  return scan.result();
}

// Render the same closed public schema in both modes, including all coverage fields.
function textReport(value: unknown, indent = ""): string {
  if (value === null) return "unavailable";
  if (typeof value !== "object") return String(value);
  const fields = Object.entries(value);
  if (!fields.length) return "none";
  return fields.map(([key, v]) => {
    const label = Array.isArray(value) ? "–" : key;
    const body = textReport(v, indent + "  ");
    return indent + label + (body.includes("\n") || body.startsWith(" ") ? "\n" : "  ") + body;
  }).join("\n");
}

export async function runCli(args: string[], write: (s: string) => void, error: (s: string) => void): Promise<number> {
  const json = args.includes("--json");
  const print = (data: unknown) => write((json ? JSON.stringify(data, null, 2) : textReport(data)) + "\n");
  if (args.length === 1 && args[0] === "--help") { write(help); return 0; }
  let options, round = "";
  try { options = parseArgs(args); }
  catch {
    if (json) print({ error: "invocation" });
    else error("Invalid arguments.\n" + help);
    return 1;
  }
  try {
    if (options.folders.length) {
      const report = await scanFolders(options.folders);
      print(report);
      return report.status === "complete" ? 0 : 1;
    }
    if (options.compare) {
      round = "Round A: ";
      const first = await single(options.inputs[0]);
      if (first.source !== "bob") throw new InputError("bobOnly");
      round = "Round B: ";
      const second = await single(options.inputs[1]);
      if (second.source !== "bob") throw new InputError("bobOnly");
      write(formatComparison(compare(observe(first.session), observe(second.session))));
      return 0;
    }
    const first = await single(options.inputs[0]);
    if (first.source !== "bob") {
      print(first.report);
      return first.report.status === "complete" ? 0 : 1;
    }
    const report = observe(first.session);
    if (json) print(toPublicReport(report));
    else write(formatReport(report));
    return 0;
  } catch (err) {
    const failure = describeError(err);
    if (json) print(failure);
    else error("Hindsight error: " + round + failure.message + (failure.line ? " Line " + failure.line : "") + "\n");
    return 1;
  }
}

if (typeof process !== "undefined" && /[/\\]cli\.(ts|js)$/.test(process.argv[1] ?? "")) {
  void runCli(process.argv.slice(2), s => process.stdout.write(s), s => process.stderr.write(s))
    .then(code => { process.exitCode = code; });
}
