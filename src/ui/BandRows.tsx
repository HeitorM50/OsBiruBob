import React, { useState } from "react";
import { totalTokens, type Band, type Slot } from "./field/bands";
import { formatInteger, formatPercent } from "./format";

export interface BandRowsProps {
  bands: readonly Band[];
  onHighlight: (slot: Slot | null) => void;
}

/** The numbers beside the needle field. Pointing at a row singles out its band. */
export function BandRows({ bands, onHighlight }: BandRowsProps): React.JSX.Element {
  const [pinned, setPinned] = useState<Slot | null>(null);
  const total = totalTokens(bands);
  return (
    <ul className="rows" aria-label="What filled the context">
      {bands.map((band) => (
        <li
          key={band.slot}
          data-band={band.slot}
          onPointerEnter={() => onHighlight(band.slot)}
          onPointerLeave={() => onHighlight(pinned)}
        >
          <button
            type="button"
            aria-pressed={pinned === band.slot}
            onFocus={() => onHighlight(band.slot)}
            onBlur={() => onHighlight(pinned)}
            onClick={() => {
              const next = pinned === band.slot ? null : band.slot;
              setPinned(next);
              onHighlight(next);
            }}
          >
            <i className="hatch" data-slot={band.slot} data-waste={band.waste || undefined} aria-hidden="true" />
            <span>
              {band.label}
              <small>{band.note}{band.estimate ? ". Estimate" : ""}</small>
            </span>
            <b>{band.estimate ? "~" : ""}{formatInteger(band.tokens)}</b>
            <span className="share">{formatPercent((band.tokens / total) * 100)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
