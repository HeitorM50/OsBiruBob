import React from "react";
import type { AnalysisError, AnalyzedExport } from "./analysis";
import { EXAMPLE_LABELS, FIRST_RUN } from "./field/example";
import { SLOT } from "./field/bands";
import { formatInteger } from "./format";
import { Key } from "./Key";

export type UploadMode = "replace" | "set-round-a" | "add-round-b";

export interface LandingProps {
  loading: boolean;
  loadingNames: readonly string[];
  errors: ReadonlyArray<AnalysisError & { id: number }>;
  errorRef: React.RefObject<HTMLElement>;
  analyses: ReadonlyArray<AnalyzedExport & { id: number }>;
  hasTranscript: boolean;
  onExample: () => void;
  onPick: (mode: UploadMode) => void;
  onFiles: (files: readonly File[]) => void;
  onDragging: (dragging: boolean) => void;
  onReturn: () => void;
  onClear: () => void;
}

function roundLabel(index: number): string {
  if (index === 0) return "Round A";
  if (index === 1) return "Round B";
  return `Session ${index + 1}`;
}

const count = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

export function scrollToLoad(behavior: ScrollBehavior): void {
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  document.getElementById("load")?.scrollIntoView?.({ behavior: reduced ? "auto" : behavior });
}

export function Landing(props: LandingProps): React.JSX.Element {
  const { analyses, errors, loading, hasTranscript } = props;
  return (
    <main
      id="main"
      onDragEnter={(event) => { event.preventDefault(); props.onDragging(true); }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) props.onDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        props.onDragging(false);
        if (!loading) props.onFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <section className="act act-open" data-act>
        <div className="pin">
          <h1 data-clear="letters">Your<br /> agent<br /> carried<br /> all this.</h1>
          <div className="opening">
            <p data-clear="text">
              One needle for each of the 17,584 tokens in a real session. Hindsight finds
              the ones that went unused and writes the config that leaves them out.
            </p>
            <div className="keys">
              <Key data-clear="box" onClick={props.onExample}>Open this session</Key>
              <Key light data-clear="box" onClick={() => scrollToLoad("smooth")}>Use your own</Key>
            </div>
          </div>
        </div>
      </section>

      <section className="act act-bands on-black" data-act>
        <div className="pin">
          <h2>59% was packed before the work began.</h2>
          <ul className="tags">
            {FIRST_RUN.map(([slot, tokens]) => (
              <li key={slot} data-band={slot}>
                <b>{slot === SLOT.idle ? "~" : ""}{formatInteger(tokens)}</b>
                {EXAMPLE_LABELS[slot]}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="act act-waste on-black" data-act>
        <div className="pin">
          <h2 data-clear="letters">About 2,716 could have stayed home.</h2>
          <p data-clear="text">
            1,541 tokens of Skills that nobody declared, and about 1,175 of tools that were never called.
          </p>
        </div>
      </section>

      <section className="act act-second" data-act>
        <div className="pin">
          <h2>Second run:<br /> 13,551.</h2>
          <p>
            Same task, with the config Hindsight wrote. Fixed overhead fell 25.9% and API
            cost 19.7%. It also took one more turn and 12m 52s longer, and Hindsight shows that too.
          </p>
        </div>
      </section>

      <section className="act act-load on-black" data-act id="load">
        <div className="pin">
          <div className="drop" data-drop data-testid="dropzone">
            {loading ? (
              <div aria-busy="true" aria-live="polite">
                <h2>Reading…</h2>
                <p>Analyzing <code>{props.loadingNames.join(", ")}</code></p>
                <p>Not a single byte left your machine.</p>
              </div>
            ) : (
              <>
                <h2>Now yours.</h2>
                <p>Drop a Claude Code or Codex .jsonl, or up to two IBM Bob .json exports.</p>
                <Key onClick={() => props.onPick("replace")}>Select files</Key>
                <p className="small">It never leaves this browser. No account, no API key.</p>
              </>
            )}
          </div>
        </div>
      </section>

      <div className="after">
        {errors.length > 0 && (
          <section className="wide" ref={props.errorRef} tabIndex={-1} aria-label="Rejected files" aria-live="polite">
            {errors.map((error) => (
              <article className="rejected" key={error.id}>
                <h2>
                  {error.code === "not-bob-export"
                    ? "Valid JSON, but not a Bob session export"
                    : "We could not read this file"}
                </h2>
                <p><code>{error.fileName}</code> — {error.message}</p>
              </article>
            ))}
          </section>
        )}

        {hasTranscript && (
          <section className="wide">
            <h2>JSONL session loaded</h2>
            <div className="keys">
              <Key small onClick={props.onReturn}>Return to diagnosis</Key>
              <Key small light onClick={props.onClear}>Clear analyses</Key>
            </div>
          </section>
        )}

        {analyses.length > 0 && (
          <section className="wide" aria-label="Analyzed files">
            <div className="split">
              <h2>{analyses.length} {analyses.length === 1 ? "session analyzed" : "sessions analyzed"}</h2>
              <Key small light onClick={props.onClear}>Clear analyses</Key>
            </div>
            <ol className="loaded">
              {analyses.map((analysis, index) => (
                <li key={analysis.id}>
                  <b>{roundLabel(index)}</b>
                  <code>{analysis.fileName}</code>
                  {analysis.source === "demo" && <span>Example</span>}
                  <span>
                    {count(analysis.report.totals.taskCount, "task")} · {count(analysis.report.totals.assistantTurns, "turn")} · {count(analysis.diagnosis.findings.length, "finding")}
                  </span>
                </li>
              ))}
            </ol>
            <div role="status">
              <p>
                <strong>Diagnosis ready.</strong>{" "}
                {analyses.length >= 2
                  ? "Rounds A and B identified; the comparison is enabled."
                  : "Add a Round B to enable the comparison."}
              </p>
              {analyses.length >= 3 && (
                <p>Three or more sessions available for future recurring analyses.</p>
              )}
            </div>
          </section>
        )}

        <section aria-label="Round A and Round B slots">
          <h2>Compare two rounds</h2>
          <div className="round" data-testid="slot-round-a">
            <div>
              <strong>Round A, the baseline</strong>
              <p>Your IBM Bob session before any configuration change.</p>
            </div>
            <Key small light disabled={hasTranscript || loading} onClick={() => props.onPick("set-round-a")}>
              {analyses[0] ? "Replace Round A" : "Select Round A"}
            </Key>
          </div>
          <div className="round" data-testid="slot-round-b">
            <div>
              <strong>Round B, after the fixes</strong>
              <p>Optional. The same task in a clean conversation, with Hindsight&apos;s config applied.</p>
            </div>
            <Key small light disabled={hasTranscript || loading} onClick={() => props.onPick("add-round-b")}>
              {analyses[1] ? "Replace Round B" : "Select Round B"}
            </Key>
          </div>
        </section>

        <section aria-labelledby="export-title">
          <h2 id="export-title">How to export a session from IBM Bob</h2>
          <ol>
            <li>Open the <strong>Tasks</strong> panel in IBM Bob IDE.</li>
            <li>
              Open the menu on the task you want to inspect and choose{" "}
              <strong>Export JSON</strong> (<code>Tasks → Export JSON</code>).
            </li>
            <li>Save the <code>.json</code> file and drop it above, or pick it as Round A or Round B.</li>
          </ol>
        </section>

        <section aria-label="What each recording gives you">
          <h2>What each recording gives you</h2>
          <table>
            <thead><tr><th scope="col">Recording</th><th scope="col">Diagnose</th><th scope="col">Fix</th><th scope="col">Compare</th></tr></thead>
            <tbody>
              <tr><th scope="row">IBM Bob</th><td>Yes</td><td>Yes</td><td>Two rounds</td></tr>
              <tr><th scope="row">Claude Code</th><td>Yes</td><td>No</td><td>No</td></tr>
              <tr><th scope="row">Codex</th><td>Yes</td><td>No</td><td>No</td></tr>
            </tbody>
          </table>
        </section>

        <section aria-label="Privacy">
          <h2>100% local processing</h2>
          <p>
            The export can contain code, paths and commands. No file is uploaded or stored;
            the analysis runs offline in this browser and is cleared on reload.
          </p>
        </section>
      </div>
    </main>
  );
}
