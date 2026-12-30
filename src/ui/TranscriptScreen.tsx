import React, { useEffect, useRef } from "react";
import { metrics } from "../domain/types";
import type { TranscriptFinding } from "../diagnose/transcript";
import type { TranscriptSummary } from "./analysis";
import { Key } from "./Key";
import { tokensPerNeedle } from "./field/bands";
import styles from "./TranscriptScreen.module.css";

const labels = {
  input: "Total input", plainInput: "Uncached input", cacheRead: "Cache read", cacheCreation: "Cache creation",
  output: "Output", reasoning: "Reasoning within output", providerTotal: "Provider total",
};

const titles = {
  "redundant-read": "Repeated file request",
  "retry-after-error": "Retry after error",
  "large-tool-output": "Large tool output",
  "cache-interruption": "Possible cache interruption",
  "always-failing-tool": "Every recorded attempt failed",
};

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

function detail({ kind, metric: m }: TranscriptFinding) {
  switch (kind) {
    case "cache-interruption": return `Cache reads fell from ${m.previous} to 0 tokens on the same model. The next input had ${m.input} tokens.`;
    case "large-tool-output": return `${m.lowerBound ? "At least " : ""}${m.value} bytes of text returned. The threshold is ${m.threshold} bytes.`;
    case "always-failing-tool": return `${m.value} failures in ${m.attempts} attempts.`;
    case "retry-after-error": return `${plural(m.value, "retry", "retries")} with the same arguments across ${m.attempts} attempts.`;
    case "redundant-read": return `The same file selection was requested ${m.value + 1} times.`;
  }
}

export function TranscriptScreen({ report, replace }: { report: TranscriptSummary; replace: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [report]);
  const perNeedle = tokensPerNeedle(report.lines);
  return (
    <main className={styles.transcript} data-testid="diagnose-screen">
          <h1 tabIndex={-1} ref={heading}>{report.source === "claude" ? "Claude Code" : "Codex"} diagnosis</h1>
        <p className="lead with-field">
          One needle for {perNeedle === 1 ? "each line" : `every ${perNeedle} lines`} of
          your file.{report.findings.length > 0 && " The yellow ones belong to a finding."}
        </p>
        <div role="status" className={styles.status}>
          <strong>{report.status === "partial" ? "Partial results" : "Analysis complete"}</strong>
          {" · "}{plural(report.lines, "line")} · {plural(report.attempts, "tool call")} · {plural(report.findings.length, "finding")}
          {report.verifiedRequests !== null && <p>{plural(report.verifiedRequests, "verified request increment")}</p>}
          {(report.counts.sidechain || report.counts.unknown) && (
            <p>Skipped {plural(report.counts.sidechain ?? 0, "sidechain record")} and {plural(report.counts.unknown ?? 0, "unknown record")}.</p>
          )}
          {report.warnings.length > 0 && (
            <details>
              <summary>Review {plural(report.warnings.length, "warning")}</summary>
              <ul>{report.warnings.map((w, i) => <li key={i}>Line {w.line} · {w.issue}</li>)}</ul>
            </details>
          )}
        </div>
        <h2>Token usage</h2>
        <p>Coverage counts {report.source === "claude" ? "responses" : "cumulative snapshots"}. A subtotal covers only the measured activity.</p>
        <dl className={styles.usage}>
          {metrics.filter(key => report.source === "claude" ?
            key !== "reasoning" && key !== "providerTotal" : key !== "plainInput").map(key => {
            const field = report.usage[key];
            return (
              <div key={key}>
                <dt>{labels[key]}</dt>
                <dd>
                  <strong>{field.total ?? "Unavailable"}</strong>{field.reason && " · " + field.reason}
                  {field.reason && field.subtotal !== null && <div>Measured subtotal {field.subtotal}</div>}
                  <div>Coverage {field.contributors} / {field.eligible}</div>
                </dd>
              </div>
            );
          })}
        </dl>
        <h2>Findings</h2>
        {report.findings.map(f => (
          <article key={f.ordinal} className={styles.finding}>
            <h3>{f.ordinal}. {titles[f.kind]}{f.tool && " · " + f.tool}</h3>
            <p>{detail(f)}</p>
            <p>{f.confidence} confidence · {f.positions.map(p =>
              "line " + p.line + (p.block ? ", block " + p.block : "")).join(" · ")}</p>
          </article>
        ))}
        <h2>Detector coverage</h2>
        <ul>{report.coverage.map(c => (
          <li key={c.kind}>{titles[c.kind]} · {c.findings ?? "Unavailable (insufficient evidence)"}</li>
        ))}</ul>
        <p>Fix and Compare are available for IBM Bob exports only.</p>
        <Key className="next" onClick={replace}>Select another file</Key>
    </main>
  );
}
