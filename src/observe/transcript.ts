import {
  metrics, publicTools, type CallFact, type Issue, type Measure, type Metric, type Outcome,
  type Position, type Sample, type TranscriptEvent, type TranscriptReport,
  type TranscriptSource, type Vector,
} from "../domain/types";
import { InputError } from "../parser/framing";

export class Budget {
  private bytes = 0;
  constructor(private entries = 262144) {}
  add(key = "", entries = 1) {
    this.bytes += new TextEncoder().encode(key).length;
    this.entries -= entries;
    if (this.entries < 0 || this.bytes > 16 * 1024 * 1024) throw new InputError("limit");
  }
}

export function byMetric<T>(make: (key: Metric) => T): Record<Metric, T> {
  return Object.fromEntries(metrics.map(k => [k, make(k)])) as Record<Metric, T>;
}

type Update = Extract<TranscriptEvent, { kind: "response" }>;
type Snapshot = Extract<TranscriptEvent, { kind: "snapshot" }>;
type Result = Extract<TranscriptEvent, { kind: "result" }>;
type Terminal = Extract<TranscriptEvent, { kind: "terminal" }>;
type Call = { -readonly [K in keyof CallFact]: CallFact[K] } & {
  conflict: boolean; returned?: Outcome; ended?: Outcome;
  fingerprint?: string; segment: number;
};
interface Response {
  at: Position;
  epoch: number;
  request: number | null;
  model: number | null;
  usage: Vector;
  positions: Partial<Record<Metric, Position>>;
  invalid: Set<Metric>;
  malformed: Set<Metric>;
  seen: Set<string>;
}

export function sum(values: number[]): number | null {
  if (!values.length) return null;
  const total = values.reduce((a, b) => a + b, 0);
  return Number.isSafeInteger(total) ? total : null;
}

export function measure(values: number[], eligible: number, incomplete: boolean, invalid = false): Measure {
  const subtotal = sum(values);
  const reason = values.length && subtotal === null ? "overflow" : invalid ? "invalid" :
    !values.length ? "missing" : incomplete || eligible !== values.length ? "incomplete" : null;
  return { total: reason ? null : subtotal, subtotal, eligible, contributors: values.length, reason };
}

export class TranscriptObserver {
  private readonly budget = new Budget();
  private readonly keys = new Map<string, number>();
  private readonly calls = new Map<string, Call>();
  private readonly responses = new Map<string | number, Response>();
  private readonly samples: Sample[] = [];
  private readonly warnings: { issue: Issue; line: number }[] = [];
  private readonly counts: Partial<Record<Issue, number>> = {};
  private readonly invalid = new Set<Metric>();
  private readonly latest: Vector = byMetric(() => null);
  private readonly validSnapshots = byMetric(() => 0);
  private readonly positions: Sample["positions"] = {};
  private previous: Vector | null = null;
  // Codex restarts its counters after filling the window. Keep what was measured.
  private readonly base = byMetric(() => 0);
  private filled = false;
  private malformed: Metric[] = [];
  private model: number | null = null;
  // A gap breaks both pairing and inference. Unknown activity only breaks
  // inferences, since an explicit result ID still identifies a pending call.
  private segment = 0;
  private epoch = 0;
  private changes = 0;
  private gap = false;
  private partial = false;
  private advances = 0;
  private snapshots = 0;

  private intern(key: string | null) {
    if (key === null) return null;
    const existing = this.keys.get(key);
    if (existing !== undefined) return existing;
    this.budget.add(key);
    this.keys.set(key, this.keys.size + 1);
    return this.keys.size;
  }

  issue(issue: Issue, line: number) {
    this.counts[issue] = (this.counts[issue] ?? 0) + 1;
    if (issue === "blank" || issue === "sidechain") return;
    if (issue === "unknown") { this.epoch++; return; }
    this.budget.add();
    this.warnings.push({ issue, line });
    if (issue === "unverified") return;
    this.partial = true;
    if (["invalid", "oversized", "encoding", "malformed", "truncated", "unidentified"].includes(issue)) {
      this.gap = true;
      this.segment++;
      this.model = null;
      this.epoch++;
    }
    if (issue === "missingId" || issue === "conflict") this.epoch++;
  }

  accept(e: TranscriptEvent) {
    switch (e.kind) {
      case "metadata":
        this.intern(e.root);
        this.intern(e.cwd);
        break;
      case "boundary":
        this.segment++;
        this.epoch++;
        this.model = null;
        break;
      case "activity": this.changes++; break;
      case "model": this.model = this.intern(e.model); break;
      case "response": this.update(e); break;
      case "snapshot": this.snapshot(e); break;
      case "call": {
        const tool = publicTools.find(t => t === e.name) ?? "other";
        const identity = this.intern(e.name)!;
        const selection = this.intern(e.args);
        const response = this.intern(e.response);
        const existing = this.calls.get(e.id);
        if (existing) {
          if (existing.identity !== identity || existing.selection !== selection || existing.custom !== e.custom ||
            existing.response !== response) this.conflict(existing, e.at);
          break;
        }
        // Reserve the ID, call, grouping and finding/evidence slots together.
        this.budget.add(e.id, 7);
        this.calls.set(e.id, { at: e.at, epoch: this.epoch, changes: this.changes, tool, identity, selection, response,
          custom: e.custom, segment: this.segment, result: null, terminal: null, outcome: "unknown", bytes: null, lowerBound: false, conflict: false });
        break;
      }
      case "terminal":
      case "result": this.pair(e); break;
    }
  }

  private conflict(call: Call, at: Position, keepBytes = false) {
    if (!call.conflict) this.issue("conflict", at.line);
    call.conflict = true;
    call.outcome = "unknown";
    call.selection = null;
    if (!keepBytes) call.bytes = null;
  }

  private pair(e: Terminal | Result) {
    const call = this.calls.get(e.id);
    if (!call || call.segment !== this.segment) return this.issue("orphan", e.at.line);
    if (call.conflict) return;
    if (e.kind === "terminal") {
      if (call.terminal && call.ended !== e.outcome) return this.conflict(call, e.at);
      if (!call.terminal) this.budget.add();
      call.terminal ??= e.at;
      call.ended = e.outcome;
    } else {
      const outcome = e.source === "claude" || (!call.custom && call.tool === "exec_command") ? e.outcome : "unknown";
      if (call.custom !== e.custom || call.result &&
        (call.fingerprint !== e.fingerprint || call.returned !== outcome || call.bytes !== e.bytes || call.lowerBound !== e.lowerBound))
        return this.conflict(call, e.at);
      if (!call.result) this.budget.add(e.fingerprint, 2);
      call.fingerprint = e.fingerprint;
      call.result ??= e.at;
      call.bytes = e.bytes;
      call.lowerBound = e.lowerBound;
      call.returned = outcome;
    }
    if (call.ended !== undefined && call.returned !== undefined && call.returned !== "unknown" && call.ended !== call.returned)
      return this.conflict(call, e.at, true);
    call.outcome = call.ended ?? call.returned ?? "unknown";
  }

  private update(e: Update) {
    const key = e.id ?? e.at.line;
    const request = this.intern(e.request);
    const model = this.intern(e.model);
    let response = this.responses.get(key);
    if (!response) {
      this.budget.add(e.id ?? "", 4);
      response = { at: e.at, epoch: this.epoch, request, model, usage: byMetric(() => null),
        positions: {}, invalid: new Set(), malformed: new Set(), seen: new Set() };
      this.responses.set(key, response);
    }
    const signature = JSON.stringify([request, model, e.usage, e.invalidFields]);
    if (response.seen.has(signature)) return;
    this.budget.add(signature);
    response.seen.add(signature);
    if (!e.id || request && response.request && request !== response.request) {
      this.issue(e.id ? "conflict" : "missingId", e.at.line);
      for (const k of metrics) response.invalid.add(k);
      return;
    }
    if (e.invalidFields.length) {
      this.issue("invalidCounter", e.at.line);
      for (const k of e.invalidFields) response.malformed.add(k);
    }
    response.request ??= request;
    if (model && response.model && response.model !== model) response.model = -1;
    else response.model ??= model;
    for (const k of metrics) {
      const value = e.usage[k];
      const old = response.usage[k];
      if (value === null || response.invalid.has(k)) continue;
      if (old !== null && value < old) {
        response.invalid.add(k);
        this.issue("decrease", e.at.line);
      } else if (old !== value) {
        response.usage[k] = value;
        response.positions[k] = e.at;
      }
    }
  }

  private snapshot(e: Snapshot) {
    const { total, last, at } = e;
    if (!e.synthetic && !e.invalidFields.length && !this.malformed.length && this.previous && metrics.every(k => total[k] === this.previous![k])) return;
    this.snapshots++;
    if (e.synthetic) {
      this.invalid.add("providerTotal");
      this.issue("synthetic", at.line);
      this.epoch++;
      this.filled = true;
      if (total.input === 0 && total.output === 0 && (this.latest.input || this.latest.output)) {
        for (const k of metrics) {
          if (k !== "providerTotal" && this.latest[k] !== null) this.base[k] = this.latest[k]!;
        }
        this.previous = total;
        return;
      }
      // Do not advance the baseline with artificial usage. A repeated
      // component still agrees with the last genuine measurement.
      for (const k of metrics) {
        if (total[k] !== null && total[k] !== this.latest[k]) this.invalid.add(k);
      }
      return;
    }
    this.malformed = e.invalidFields;
    if (this.malformed.length) this.issue("invalidCounter", at.line);
    let verified = !this.malformed.length;
    const bad = new Set<Metric>();
    if (total.cacheRead !== null && total.input !== null && total.cacheRead > total.input) bad.add("cacheRead");
    if (total.reasoning !== null && total.output !== null && total.reasoning > total.output) bad.add("reasoning");
    if (!this.filled && total.providerTotal !== null && total.input !== null && total.output !== null &&
      total.input + total.output !== total.providerTotal) bad.add("providerTotal");
    if (bad.size) this.issue("subset", at.line);
    for (const k of metrics) {
      if (k === "providerTotal" && this.filled) continue;
      const raw = total[k];
      const value = raw === null ? null : raw + this.base[k];
      const before = this.previous ? this.previous[k] : 0;
      const prior = this.latest[k];
      if (value !== null && prior !== null && value < prior) {
        this.issue("decrease", at.line);
        bad.add(k);
      }
      if (bad.has(k)) this.invalid.add(k);
      if (value !== null && !this.invalid.has(k)) {
        this.latest[k] = value;
        this.validSnapshots[k]++;
        this.positions[k] = at;
      }
      if (["input", "cacheRead", "output"].includes(k) || last[k] !== null || raw !== null)
        if (raw === null || before === null || this.invalid.has(k) || raw - before !== last[k]) verified = false;
    }
    this.previous = total;
    if (!bad.size) this.advances++;
    if (!verified || last.cacheRead === null || last.input === null || last.output === null ||
      last.cacheRead > last.input || (last.reasoning ?? 0) > last.output) {
      this.issue("unverified", at.line);
      this.epoch++;
      return;
    }
    this.budget.add("", 3);
    this.samples.push({ at, epoch: this.epoch, model: this.model, input: last.input, cacheRead: last.cacheRead,
      positions: { ...this.positions } });
  }

  finish(source: TranscriptSource, lines: number): TranscriptReport {
    const calls: CallFact[] = [];
    for (const call of this.calls.values()) {
      if (!call.result && !call.terminal) this.issue("unfinished", call.at.line);
      const { conflict, returned, ended, segment, fingerprint, ...fact } = call;
      calls.push(fact);
    }
    const values = byMetric<number[]>(() => []);
    for (const r of this.responses.values()) {
      for (const k of r.malformed) {
        if (r.usage[k] === null) r.invalid.add(k);
      }
      const usage = byMetric(k => r.invalid.has(k) ? null : r.usage[k]);
      const parts = [usage.plainInput, usage.cacheRead, usage.cacheCreation];
      usage.input = parts.every(n => n !== null) ? sum(parts) : null;
      if (parts.every(n => n !== null) && usage.input === null) {
        this.issue("overflow", r.at.line);
        this.invalid.add("input");
      }
      for (const k of metrics) {
        const value = usage[k];
        if (value !== null) values[k].push(value);
        if (r.invalid.has(k)) this.invalid.add(k);
      }
      for (const key of ["plainInput", "cacheRead", "cacheCreation"] as const) {
        if (r.invalid.has(key)) this.invalid.add("input");
      }
      this.samples.push({ at: r.at, model: r.model === -1 ? null : r.model, epoch: r.epoch,
        input: usage.input, cacheRead: usage.cacheRead, positions: r.positions });
    }
    const usage = byMetric(k => {
      if (source === "claude") {
        const field = measure(values[k], this.responses.size, this.gap, this.invalid.has(k));
        if (field.reason === "overflow") this.issue("overflow", lines);
        return field;
      }
      const value = this.latest[k];
      const result = measure(value === null ? [] : [value], 1, this.gap || this.previous?.[k] == null,
        this.invalid.has(k) || this.malformed.includes(k));
      return { ...result, eligible: this.snapshots, contributors: this.validSnapshots[k] };
    });
    return { source, lines, status: this.partial ? "partial" : "complete", usage,
      counts: this.counts, warnings: this.warnings, calls, samples: this.samples,
      responses: this.responses.size, verifiedRequests: this.samples.length, advances: this.advances };
  }
}
