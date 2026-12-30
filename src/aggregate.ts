import { metrics, publicTools, type SourceSession } from "./domain/types";
import { wasteKinds, type PublicTranscript } from "./diagnose/transcript";
import { Budget, byMetric } from "./observe/transcript";
import { InputError } from "./parser/framing";

export class Scan {
  readonly budget = new Budget(65536);
  readonly files = {
    accepted: 0, partial: 0, duplicates: 0, rejected: 0, unreadable: 0, inactive: 0, protected: 0,
    child: 0, sidechainRecords: 0, skippedDirectories: 0, fork: 0, provenance: 0, links: 0, limited: 0, missingProject: 0,
  };
  exhausted = false;
  private readonly roots = new Set<string>();
  private readonly projects = new Map<string | null, {
    project: number | null; sessions: number; calls: number; findings: number;
  }>();
  private readonly tools = publicTools.map(tool => ({ tool, roots: 0, attempts: 0, failures: 0, unknown: 0 }));
  private readonly waste = wasteKinds.map(kind => ({ kind, roots: 0, findings: 0, evaluated: 0 }));
  private readonly usage = byMetric(() => ({ subtotal: null as number | null, complete: 0, measured: 0, overflow: false }));

  reject(error: unknown) {
    if (!(error instanceof InputError)) this.files.unreadable++;
    else if (error.code === "child" || error.code === "fork" || error.code === "provenance") this.files[error.code]++;
    else if (error.code === "limit") this.files.limited++;
    // Nothing was measured there, so no usage is missing from the totals.
    else if (error.code === "empty" || error.code === "inactive") this.files.inactive++;
    else this.files.rejected++;
  }

  fold(session: Exclude<SourceSession, { source: "bob" }>, report: PublicTranscript) {
    const key = session.source + ":" + session.root;
    if (this.roots.has(key)) { this.files.duplicates++; return; }
    const { cwd } = session;
    let project = this.projects.get(cwd);
    this.budget.add(key);
    if (!project) {
      this.budget.add(cwd ?? "");
      const ordinal = this.projects.size + (this.projects.has(null) ? 0 : 1);
      project = { project: cwd === null ? null : ordinal, sessions: 0, calls: 0, findings: 0 };
      this.projects.set(cwd, project);
    }
    this.roots.add(key);
    this.files.accepted++;
    if (report.status === "partial") this.files.partial++;
    this.files.sidechainRecords += report.counts.sidechain ?? 0;
    if (cwd === null) this.files.missingProject++;
    project.sessions++;
    project.calls += report.calls.length;
    project.findings += report.findings.length;
    for (const k of metrics) {
      const field = report.usage[k], sum = this.usage[k];
      if (field.total !== null) sum.complete++;
      if (field.subtotal === null) continue;
      sum.measured++;
      const next = (sum.subtotal ?? 0) + field.subtotal;
      if (!Number.isSafeInteger(next)) sum.overflow = true;
      sum.subtotal = sum.overflow ? null : next;
    }
    const seen = new Set<string>();
    for (const call of report.calls) {
      const row = this.tools.find(t => t.tool === call.tool)!;
      if (!seen.has(call.tool)) row.roots++;
      seen.add(call.tool);
      row.attempts++;
      if (call.outcome === "failure") row.failures++;
      if (call.outcome === "unknown") row.unknown++;
    }
    for (const { kind, findings } of report.coverage) {
      if (findings === null) continue;
      const row = this.waste.find(w => w.kind === kind)!;
      row.evaluated++;
      if (findings) row.roots++;
      row.findings += findings;
    }
  }

  result() {
    const f = this.files;
    const missingRoots = !!(f.unreadable || f.rejected || f.limited || f.protected || this.exhausted);
    const partial = missingRoots || f.partial > 0 || metrics.some(k => this.usage[k].overflow);
    const status = !f.accepted ? "failed" : partial ? "partial" : "complete";
    return {
      status, ...(!f.accepted ? { error: "no-usable-roots" } : {}),
      files: f, exhausted: this.exhausted,
      usage: byMetric(k => {
        const u = this.usage[k];
        return { ...u, eligible: f.accepted, total: !missingRoots && u.complete === f.accepted ? u.subtotal : null };
      }),
      projects: [...this.projects.values()].sort((a, b) => (a.project ?? Infinity) - (b.project ?? Infinity)),
      tools: this.tools.filter(t => t.attempts),
      waste: this.waste.map(w => w.evaluated ? w : { ...w, findings: null, roots: null }),
    };
  }
}
