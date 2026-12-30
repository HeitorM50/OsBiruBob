import React, { useEffect, useRef, useState } from "react";
import { SLOT, totalTokens, type Band, type Slot } from "./field/bands";
import { formatInteger, formatTokens } from "./format";

export interface FixPreviewProps {
  bands: readonly Band[];
  /** Estimated tokens per turn that the suggested MCP servers would add. */
  mcpCost: number;
  active: readonly Slot[];
  onChange: (slots: readonly Slot[]) => void;
}

/** Runs the displayed number to its new value. Jumps when motion is reduced. */
function useRunning(target: number): number {
  const [shown, setShown] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const start = current.current;
    if (start === target) return;
    if (typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = target;
      setShown(target);
      return;
    }
    const began = performance.now();
    let request = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - began) / 600));
      current.current = t === 1 ? target : start + (target - start) * (1 - (1 - t) ** 3);
      setShown(current.current);
      if (t < 1) request = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(request);
  }, [target]);
  return shown;
}

/** Shows what each fix would take out of the same session. Always an estimate. */
export function FixPreview({ bands, mcpCost, active, onChange }: FixPreviewProps): React.JSX.Element | null {
  const waste = (slot: Slot): number =>
    bands.find((band) => band.slot === slot && band.waste)?.tokens ?? 0;
  const fixes = [
    { slot: SLOT.skills, title: "Turn off unused Skills", note: "Upper bound", change: -waste(SLOT.skills) },
    { slot: SLOT.idle, title: "Load only the tool groups in use", note: "Estimate", change: -waste(SLOT.idle) },
    { slot: SLOT.added, title: "Add the suggested MCP servers", note: "Adds weight on every turn. Estimate", change: mcpCost },
  ].filter((fix) => fix.change !== 0);
  const total = totalTokens(bands);
  const target = fixes.reduce((sum, fix) => sum + (active.includes(fix.slot) ? fix.change : 0), total);
  const shown = useRunning(target);
  if (fixes.length === 0) return null;

  return (
    <section className="preview" aria-labelledby="preview-title" data-testid="fix-preview">
      <h2 id="preview-title">Try it on this session</h2>
      <p className="preview-total" aria-hidden="true">
        {target === total ? "" : "About "}{formatTokens(shown)}
      </p>
      <p className="visually-hidden" role="status">
        {target === total ? "" : "About "}{formatTokens(target)}
      </p>
      <p className="lead">
        {active.length === 0
          ? "Switch a fix on to see what leaves the context."
          : "An estimate. Only a second run confirms it."}
      </p>
      <div role="group" aria-label="Fixes to try">
        {fixes.map((fix) => (
          <label key={fix.slot} className="switch">
            <input
              type="checkbox"
              checked={active.includes(fix.slot)}
              onChange={(event) => onChange(
                event.currentTarget.checked
                  ? [...active, fix.slot] : active.filter((slot) => slot !== fix.slot)
              )}
            />
            <b>{fix.title}</b>
            <em>{fix.change < 0 ? "−" : "+"}{formatInteger(Math.abs(fix.change))}</em>
            <small>{fix.note}</small>
          </label>
        ))}
      </div>
    </section>
  );
}
