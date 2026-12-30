/**
 * DiagnoseScreen — unified step 2 of Load → Diagnose → Fix → Compare.
 *
 * Combines the former Diagnosis (context window) and Findings screens into
 * four ordered parts with zero duplication:
 *  1. Bands: the rows linked to the needle field, and the facts of the task
 *  2. Context summary, pressure and every source in the export
 *  3. Findings grouped by type, each with a "See fix →" link to its prescription
 *  4. Tools used from the selected inventory, and the glossary
 */

import React, { useId } from "react";
import type {
  ContextSummary,
  DiagnosticBlocker,
  Finding,
  Prescription,
  TaskReport,
} from "../domain/types";
import { displayToolName } from "../domain/identifier";
import ContextWindowScreen from "./ContextWindowScreen";
import { FindingsScreen } from "./FindingsScreen";
import { formatCurrency, formatDuration, formatInteger, formatPercent, formatTokens } from "./format";
import { BandRows } from "./BandRows";
import { Key } from "./Key";
import { tokensPerNeedle, totalTokens, type Band, type Slot } from "./field/bands";
import { Glossary } from "./Glossary";
import styles from "./DiagnoseScreen.module.css";

export interface DiagnoseScreenProps {
  context: ContextSummary | null;
  /** The same context, grouped as the needle field draws it. */
  bands?: readonly Band[];
  onHighlightBand?: (slot: Slot | null) => void;
  onContinue?: () => void;
  findings: readonly Finding[];
  blockers: readonly DiagnosticBlocker[];
  prescriptions: readonly Prescription[];
  onNavigateToPrescription: (prescriptionId: string) => void;
  focusedFindingId?: string | null;
  /** Root tasks in the export; when more than 1, renders a "Task N of M" selector. */
  tasks?: readonly TaskReport[];
  selectedTaskIndex?: number;
  onSelectTaskIndex?: (index: number) => void;
  /** Context window size input controls passed to ContextWindowScreen. */
  maxContextWindowInput?: string;
  onMaxContextWindowChange?: (value: string) => void;
  contextWindowAssumed?: boolean;
}

export function DiagnoseScreen({
  context,
  bands = [],
  onHighlightBand = () => {},
  onContinue,
  findings,
  blockers,
  prescriptions,
  onNavigateToPrescription,
  focusedFindingId = null,
  tasks,
  selectedTaskIndex = 0,
  onSelectTaskIndex,
  maxContextWindowInput,
  onMaxContextWindowChange,
  contextWindowAssumed = false,
}: DiagnoseScreenProps): React.JSX.Element {
  const taskSelectId = useId();
  const hasMultipleTasks =
    tasks !== undefined && tasks.length > 1 && onSelectTaskIndex !== undefined;

  if (tasks?.length === 0) {
    return (
      <main className={styles.screen} data-testid="diagnose-screen">
        <h1 className={styles.heading}>No root task available</h1>
      </main>
    );
  }

  const task = tasks?.[selectedTaskIndex];
  const perNeedle = tokensPerNeedle(totalTokens(bands));
  const used = tasks?.[selectedTaskIndex]?.toolInventory?.used;
  const heading =
    context !== null
      ? `${formatTokens(context.fixedOverhead)} before any work`
      : "Context & findings";

  return (
    <main className={styles.screen} data-testid="diagnose-screen">
      <header className={styles.header}>
        <div className={styles.headerRow}>
          <div>
            <h1 className={styles.heading}>{heading}</h1>
          </div>

          {hasMultipleTasks && (
            <div className={styles.taskSelector}>
              <label htmlFor={taskSelectId} className={styles.taskSelectorLabel}>
                Task {selectedTaskIndex + 1} of {tasks.length}
              </label>
              <select
                id={taskSelectId}
                aria-label="Select task"
                className={styles.taskSelect}
                value={selectedTaskIndex}
                onChange={(event) =>
                  onSelectTaskIndex(Number(event.currentTarget.value))
                }
                data-testid="task-selector"
              >
                {tasks.map((task, index) => (
                  <option key={task.taskId} value={index}>
                    Task {index + 1} of {tasks.length}
                    {task.context === null ? " (context unavailable)" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {context !== null && context.reportedTotal > 0 && (
          <p className="lead">
            Fixed context is {formatPercent((context.fixedOverhead / context.reportedTotal) * 100)} of
            the {formatInteger(context.reportedTotal)} this session reached.
            <span className="with-field">
              {perNeedle > 1 && ` One needle is ${perNeedle} tokens.`} Point at a row to single it out.
            </span>
          </p>
        )}
      </header>

      {bands.length > 0 && <BandRows bands={bands} onHighlight={onHighlightBand} />}
      {task && (
        <dl className="facts">
          <div><dt>Turns</dt><dd>{formatInteger(task.turns.length)}</dd></div>
          <div><dt>Tool calls</dt><dd>{formatInteger(task.toolCalls.length)}</dd></div>
          <div><dt>Cost</dt><dd>{formatCurrency(task.cost)}</dd></div>
          <div><dt>Duration</dt><dd>{formatDuration(task.durationMs)}</dd></div>
        </dl>
      )}

      {context !== null ? (
        <ContextWindowScreen
          context={context}
          embedded
          maxContextWindowInput={maxContextWindowInput}
          onMaxContextWindowChange={onMaxContextWindowChange}
          contextWindowAssumed={contextWindowAssumed}
        />
      ) : (
        <section
          className={styles.unavailableCard}
          data-testid="diagnosis-empty-state"
          aria-label="Context window breakdown unavailable"
        >
          <h2>Context window breakdown unavailable</h2>
          <p>
            This task has no <code>contextWindowBreakdown</code>. IBM Bob drops
            the breakdown once a task reaches status completed, so this is a
            normal export state rather than an error. Findings remain available
            below.
          </p>
        </section>
      )}

      <FindingsScreen
        findings={findings}
        blockers={blockers}
        prescriptions={prescriptions}
        onNavigateToPrescription={onNavigateToPrescription}
        focusedFindingId={focusedFindingId}
        embedded
      />

      <section className={styles.inventory} aria-labelledby="inventory-title">
        <h2 id="inventory-title">
          Tools used from inventory{used && <span> ({used.length})</span>}
        </h2>
        {!used ? (
          <p>Tool inventory unavailable</p>
        ) : used.length === 0 ? (
          <p>No tools from this inventory were called</p>
        ) : (
          <ul aria-label="Tools used from inventory">
            {used.map((name) => (
              <li key={name}><code>{displayToolName(name)}</code></li>
            ))}
          </ul>
        )}
      </section>

      <Glossary />

      {onContinue && <Key className="next" onClick={onContinue}>Take the waste out</Key>}
    </main>
  );
}
