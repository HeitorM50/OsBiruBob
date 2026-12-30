import React, { useEffect, useLayoutEffect, useRef } from "react";
import { createField, type FieldController, type FieldScene } from "./controller";

/** The canvas behind the page. Decorative: hidden from assistive technology. */
export function NeedleField({ scene }: { scene: FieldScene }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wires = useRef<SVGSVGElement>(null);
  const controller = useRef<FieldController | null>(null);

  useLayoutEffect(() => {
    if (!canvas.current || !wires.current) return;
    controller.current = createField(canvas.current, wires.current);
    document.documentElement.classList.toggle("no-field", controller.current === null);
    return () => controller.current?.dispose();
  }, []);

  // After layout, so that the field is measured against the new screen.
  useEffect(() => { controller.current?.show(scene); }, [scene]);

  return (
    <>
      <canvas ref={canvas} className="field" aria-hidden="true" />
      <svg ref={wires} className="wires" aria-hidden="true" />
    </>
  );
}
