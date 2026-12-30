import { type CallFact, type Position, type PublicTool, type TranscriptReport } from "../domain/types";

export const wasteKinds = ["redundant-read", "retry-after-error", "large-tool-output",
  "cache-interruption", "always-failing-tool"] as const;
export type WasteKind = typeof wasteKinds[number];
export interface TranscriptFinding {
  ordinal: number;
  kind: WasteKind;
  tool?: PublicTool;
  confidence: "high" | "medium" | "low";
  positions: Position[];
  metric: {
    value: number;
    unit: "repeats" | "retries" | "bytes" | "tokens" | "failures";
    threshold?: number;
    lowerBound?: boolean;
    previous?: number;
    input?: number;
    attempts?: number;
  };
}

const threshold = 65536;
const end = (call: CallFact) => Math.max(call.result?.line ?? 0, call.terminal?.line ?? 0);
const evidence = (calls: CallFact[]) => calls.flatMap(c => [c.at, c.result, c.terminal].filter(p => p !== null));

export function diagnoseTranscript(report: TranscriptReport) {
  const findings: TranscriptFinding[] = [];
  const eligible = new Set<WasteKind>();
  function add(kind: WasteKind, confidence: TranscriptFinding["confidence"], positions: Position[],
    metric: TranscriptFinding["metric"], tool?: PublicTool) {
    findings.push({ ordinal: findings.length + 1, kind, confidence, positions, metric, ...(tool ? { tool } : {}) });
  }

  const groups = new Map<number, CallFact[]>();
  // One open chain per selection, so reading A, B, A still repeats A.
  const reads = new Map<number, CallFact[]>();
  let mutationUntil = 0;
  let epoch = -1, changes = -1;
  function finishChain(chain: CallFact[]) {
    if (chain.length > 1) add("redundant-read", chain.some(c => c.outcome === "unknown") ? "low" : "medium",
      evidence(chain), { value: chain.length - 1, unit: "repeats" }, chain[0].tool);
  }
  function finishReads() {
    for (const chain of reads.values()) finishChain(chain);
    reads.clear();
  }

  for (const c of report.calls) {
    const group = groups.get(c.identity) ?? [];
    group.push(c);
    groups.set(c.identity, group);
    if (c.bytes !== null && (!c.lowerBound || c.bytes >= threshold)) {
      eligible.add("large-tool-output");
      if (c.bytes >= threshold && c.result) add("large-tool-output", "high", [c.result],
        { value: c.bytes, unit: "bytes", threshold, lowerBound: c.lowerBound }, c.tool);
    }
    if (epoch !== c.epoch || changes !== c.changes) {
      finishReads();
      epoch = c.epoch;
      changes = c.changes;
    }
    const read = report.source === "claude" ? c.tool === "Read" : !c.custom && c.tool === "read_file";
    if (!read) {
      // Even an unfamiliar tool can modify a file while another call is running.
      mutationUntil = Math.max(mutationUntil, end(c) || Infinity);
      finishReads();
      continue;
    }
    if (c.at.line <= mutationUntil || c.outcome === "failure" || !c.result || c.selection === null ||
      (report.source === "claude" && c.response === null)) {
      finishReads();
      continue;
    }
    const separated = (prev: CallFact) =>
      end(prev) < c.at.line && (c.response === null || c.response !== prev.response);
    if (!eligible.has("redundant-read") && [...reads.values()].some(chain => separated(chain.at(-1)!)))
      eligible.add("redundant-read");
    const chain = reads.get(c.selection);
    if (chain && separated(chain.at(-1)!)) chain.push(c);
    else {
      if (chain) finishChain(chain);
      reads.set(c.selection, [c]);
    }
  }
  finishReads();

  for (const attempts of groups.values()) {
    const tool = attempts[0].tool;
    if (attempts.length >= 3 && report.status === "complete" && attempts.every(c => c.outcome !== "unknown")) {
      eligible.add("always-failing-tool");
      if (attempts.every(c => c.outcome === "failure"))
        add("always-failing-tool", "high", evidence(attempts),
          { unit: "failures", value: attempts.length, attempts: attempts.length }, tool);
    }
    let chain: CallFact[] = [];
    function finishRetries() {
      if (chain.length > 1) add("retry-after-error", "medium", evidence(chain),
        { value: chain.length - 1, unit: "retries", attempts: chain.length }, tool);
      chain = [];
    }
    for (const c of attempts) {
      const prev = chain.at(-1);
      if (c.outcome === "unknown" || c.selection === null) {
        finishRetries();
        continue;
      }
      if (prev) {
        const separated = prev.epoch === c.epoch && end(prev) < c.at.line &&
          (prev.response === null || prev.response !== c.response);
        if (separated) eligible.add("retry-after-error");
        if (!separated || prev.custom !== c.custom || prev.selection !== c.selection) finishRetries();
      }
      if (c.outcome === "failure") chain.push(c);
      else {
        if (chain.length) chain.push(c);
        finishRetries();
      }
    }
    finishRetries();
  }

  for (let i = 1; i < report.samples.length; i++) {
    const a = report.samples[i - 1], b = report.samples[i];
    if (a.epoch !== b.epoch || !a.model || a.model !== b.model || !a.input || !b.input ||
      a.cacheRead === null || b.cacheRead === null || b.input < a.cacheRead) continue;
    eligible.add("cache-interruption");
    if (a.cacheRead > 0 && b.cacheRead === 0) add("cache-interruption", "medium",
      [a.positions.cacheRead ?? a.at, b.positions.cacheRead ?? b.at],
      { unit: "tokens", value: 0, previous: a.cacheRead, input: b.input });
  }
  const coverage = wasteKinds.map(kind => ({
    kind, findings: eligible.has(kind) ? findings.filter(f => f.kind === kind).length : null,
    reason: eligible.has(kind) ? null : "insufficient-evidence",
  }));
  return { findings, coverage };
}

// Explicit projection. Do not spread internal observations into a public result.
export function publicTranscript(report: TranscriptReport) {
  const { source, status, lines, usage, responses, advances, counts, warnings } = report;
  return {
    source, status, lines, usage, responses: source === "claude" ? responses : null,
    advances: source === "codex" ? advances : null,
    verifiedRequests: source === "codex" ? report.verifiedRequests : null, counts, warnings,
    calls: report.calls.map(({ tool, at, result, terminal, outcome, bytes, lowerBound }, i) =>
      ({ ordinal: i + 1, tool, at, result, terminal, outcome, bytes, lowerBound })),
    samples: report.samples.map(({ at, input, cacheRead, positions }, i) =>
      ({ ordinal: i + 1, at, input, cacheRead, positions })),
    ...diagnoseTranscript(report),
  };
}
export type PublicTranscript = ReturnType<typeof publicTranscript>;
