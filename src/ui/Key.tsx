import React from "react";

interface KeyProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** The light key is the quieter choice next to a main one. */
  light?: boolean;
  small?: boolean;
}

/** The product's button: a block that sinks when pressed. */
export function Key({ light = false, small = false, className = "", children, ...rest }: KeyProps): React.JSX.Element {
  return (
    <button type="button" {...rest} className={`key ${light ? "key-light" : ""} ${small ? "key-small" : ""} ${className}`}>
      {!light && !small && (
        <span className="key-needles" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => <i key={i} />)}
        </span>
      )}
      {children}
    </button>
  );
}
