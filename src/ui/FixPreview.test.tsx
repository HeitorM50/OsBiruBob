// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BandRows } from "./BandRows";
import { FixPreview } from "./FixPreview";
import { SLOT, type Band, type Slot } from "./field/bands";

afterEach(cleanup);

const band = (slot: Slot, label: string, tokens: number, waste: boolean): Band =>
  ({ slot, label, note: "", tokens, waste, estimate: slot === SLOT.idle });
const bands = [
  band(SLOT.talk, "Conversation", 7000, false),
  band(SLOT.skills, "Skills", 1500, true),
  band(SLOT.idle, "Idle tools", 1000, true),
];

function Harness({ mcpCost }: { mcpCost: number }): React.JSX.Element {
  const [active, setActive] = useState<readonly Slot[]>([]);
  return <FixPreview bands={bands} mcpCost={mcpCost} active={active} onChange={setActive} />;
}

describe("FixPreview", () => {
  it("adds and removes each fix from the total, labelled as an estimate", () => {
    render(<Harness mcpCost={780} />);
    expect(screen.getByRole("status").textContent).toBe("9,500 tokens");
    fireEvent.click(screen.getByRole("checkbox", { name: /Skills/ }));
    expect(screen.getByRole("status").textContent).toBe("About 8,000 tokens");
    fireEvent.click(screen.getByRole("checkbox", { name: /MCP/ }));
    expect(screen.getByRole("status").textContent).toBe("About 8,780 tokens");
    fireEvent.click(screen.getByRole("checkbox", { name: /Skills/ }));
    expect(screen.getByRole("status").textContent).toBe("About 10,280 tokens");
  });

  it("offers nothing when there is nothing to change", () => {
    const { container } = render(
      <FixPreview bands={[bands[0]]} mcpCost={0} active={[]} onChange={() => {}} />
    );
    expect(container.firstChild).toBeNull();
  });
});

it("BandRows highlights on hover and keeps a pinned row", () => {
  const onHighlight = vi.fn();
  render(<BandRows bands={bands} onHighlight={onHighlight} />);
  const row = screen.getByRole("button", { name: /Skills/ });
  fireEvent.click(row);
  expect(row.getAttribute("aria-pressed")).toBe("true");
  fireEvent.pointerEnter(screen.getByText("Idle tools").closest("li")!);
  expect(onHighlight).toHaveBeenLastCalledWith(SLOT.idle);
  fireEvent.pointerLeave(screen.getByText("Idle tools").closest("li")!);
  expect(onHighlight).toHaveBeenLastCalledWith(SLOT.skills);
  fireEvent.click(row);
  expect(onHighlight).toHaveBeenLastCalledWith(null);
});
