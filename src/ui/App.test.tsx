// @vitest-environment jsdom

import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sampleExport from "../../fixtures/sample-export.json?raw";
import roundBExport from "../../benchmark/rodada-b.json?raw";
import App from "./App";

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  delete document.documentElement.dataset.theme;
  document.documentElement.style.colorScheme = "";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function exportFile(name: string): File {
  return new File([sampleExport], name, { type: "application/json" });
}

async function returnToLoadAfterAnalysis(): Promise<void> {
  await screen.findByTestId("diagnose-screen");
  fireEvent.click(screen.getByRole("button", { name: "1 · Load" }));
}

describe("App Load → Diagnose → Fix → Compare flow", () => {
  it("renders the 4-step navigation and permanent privacy guarantee", () => {
    render(<App />);

    expect(
      screen.getByRole("heading", {
        name: "The retrospective your agent session never had",
      })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /See an example/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select files" })).toBeTruthy();
    expect(screen.getByText("100% local processing")).toBeTruthy();
    expect(screen.getByText(/No file is uploaded/)).toBeTruthy();

    expect(screen.getByRole("button", { name: "1 · Load" })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "2 · Diagnose" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "3 · Fix" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "4 · Compare" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it("loads the bundled example (Round A and Round B) through the full pipeline without network", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));
    await returnToLoadAfterAnalysis();

    expect(screen.getByText("Round A")).toBeTruthy();
    expect(screen.getByText("Round B")).toBeTruthy();
    expect(screen.getAllByText("Example").length).toBeGreaterThan(0);
    expect(screen.getByText(/1 task · 5 turns · 4 findings/)).toBeTruthy();
    expect(screen.getByText(/comparison is enabled/)).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("advances to unified Diagnose with summary, context bar+legend, and findings without duplicate projectRules alert", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));

    expect(await screen.findByTestId("diagnose-screen")).toBeTruthy();
    expect(screen.getByTestId("context-summary-row")).toBeTruthy();
    expect(screen.getByTestId("context-legend")).toBeTruthy();

    // No separate projectRules = 0 alert card; the Finding fulfills that role
    expect(screen.queryByTestId("project-rules-alert")).toBeNull();

    // Baseline aggregates, kept distinct from one another, with token units
    expect(screen.getByTestId("fixed-overhead").textContent).toBe("10,439 tokens");
    expect(screen.getByTestId("conversation-tokens").textContent).toBe("7,145 tokens");
    expect(screen.getByTestId("reported-total").textContent).toBe("17,584 tokens");
    expect(screen.getByTestId("breakdown-tokens-projectRules").textContent).toBe("0 tokens");
    expect(
      screen.getByRole("heading", {
        name: "10,439 tokens of fixed overhead before work begins",
      })
    ).toBeTruthy();
    expect(screen.getByTestId("assumed-badge").textContent).toBe("assumed");
    expect(screen.getByTestId("glossary")).toBeTruthy();

    const used = screen.getByRole("list", { name: "Tools used from inventory" });
    expect(within(used).getAllByRole("listitem").map(item => item.textContent)).toEqual([
      "list_files", "read_file", "update_todo_list", "write_file", "execute_command",
    ]);

    // Findings are rendered directly on Diagnose with shared labels
    expect(screen.getByText("Project rules missing")).toBeTruthy();
    expect(screen.getByText("Idle tools")).toBeTruthy();
    expect(screen.getByText("Undeclared skill overhead")).toBeTruthy();
    expect(screen.getByText("MCP server candidate")).toBeTruthy();
    expect(screen.getAllByText("No findings of this type.")).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: "See fix →" })).toHaveLength(4);
  });

  it("navigates bidirectionally between Diagnose findings and Fix prescriptions", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));
    expect(await screen.findByTestId("diagnose-screen")).toBeTruthy();

    // Click "See fix →" on the MCP server candidate finding
    const mcpRow = screen
      .getByText("MCP server candidate")
      .closest("[data-finding-id]") as HTMLElement;
    const seeFixBtn = within(mcpRow).getByRole("button", { name: "See fix →" });
    fireEvent.click(seeFixBtn);

    // Lands on Fix with the MCPs tab active and Docker MCP Server visible
    expect(screen.getByTestId("fix-screen")).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: /^MCPs/ }).getAttribute("aria-selected")
    ).toBe("true");
    expect(screen.getAllByText(/Docker MCP Server/).length).toBeGreaterThan(0);

    // Click back-link "← View finding" to return to Diagnose with that finding expanded & focused
    fireEvent.click(
      screen.getByRole("button", { name: "View finding: MCP server candidate" })
    );
    expect(screen.getByTestId("diagnose-screen")).toBeTruthy();
    const focusedRow = document.querySelector('[data-focused="true"]');
    expect(focusedRow).not.toBeNull();
    expect(focusedRow?.textContent).toContain("MCP server candidate");
    expect(focusedRow?.textContent).toContain("Source excerpt");
  });

  it("opens Fix with only non-empty tabs (no Subagents) and new core fields", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));
    expect(await screen.findByTestId("diagnose-screen")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "3 · Fix" }));
    expect(
      screen.getByRole("heading", {
        name: "Corrected configuration, ready to copy.",
      })
    ).toBeTruthy();
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    expect(screen.queryByRole("tab", { name: /Subagents/ })).toBeNull();

    // Tools tab has custom_modes.yaml
    fireEvent.click(screen.getByRole("tab", { name: /^Tools/ }));
    expect(screen.getByText(".bob/custom_modes.yaml")).toBeTruthy();

    // AGENTS.md tab has new file
    fireEvent.click(screen.getByRole("tab", { name: /^AGENTS\.md/ }));
    expect(screen.getByText("new file")).toBeTruthy();

    // MCPs tab has Docker MCP Server
    fireEvent.click(screen.getByRole("tab", { name: /^MCPs/ }));
    const mcpPanel = document.querySelector("#panel-mcps") as HTMLElement;
    expect(within(mcpPanel).getAllByText(/Docker MCP Server/).length).toBeGreaterThan(0);
    expect(within(mcpPanel).getByText(/2 matching commands/)).toBeTruthy();
  });

  it("treats a comparison with only Round A as a normal next step", async () => {
    const readText = vi.fn(async () => sampleExport);
    render(<App readText={readText} />);

    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("round-a.json")] },
    });
    await returnToLoadAfterAnalysis();
    expect(screen.getByText("Round A")).toBeTruthy();

    const compareStep = screen.getByRole("button", {
      name: "4 · Compare",
    }) as HTMLButtonElement;
    expect(compareStep.disabled).toBe(false);
    fireEvent.click(compareStep);

    expect(
      screen.getByRole("heading", {
        name: "Round B has not been loaded yet.",
      })
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("compares the first two accepted exports through the application flow", async () => {
    const readText = vi.fn(async (file: File) =>
      file.name === "round-b.json" ? roundBExport : sampleExport
    );
    render(<App readText={readText} />);

    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: {
        files: [exportFile("round-a.json"), exportFile("round-b.json")],
      },
    });

    await returnToLoadAfterAnalysis();
    expect(screen.getByText("Round B")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "4 · Compare" }));

    expect(screen.getByText("Valid export metrics")).toBeTruthy();
    expect(
      screen.getByRole("table", { name: "Metrics calculated by Hindsight" })
    ).toBeTruthy();
    expect(screen.getByText("Undeclared skill overhead")).toBeTruthy();
    expect(screen.getByText("18 of 23")).toBeTruthy();
    expect(screen.getByText("12 of 17")).toBeTruthy();
  });

  it("excludes subtasks (parentId !== null) from AGENTS.md via rootTaskIds", async () => {
    const parsed = JSON.parse(sampleExport) as {
      tasks: Array<{
        task: { id: string; parentId?: string | null };
        messages: unknown[];
      }>;
    };
    // Clone the root task as a subtask with a distinct task ID
    const subtask = JSON.parse(JSON.stringify(parsed.tasks[0])) as {
      task: { id: string; parentId: string | null };
      messages: unknown[];
    };
    subtask.task.id = "subtask-excluded-1";
    subtask.task.parentId = parsed.tasks[0].task.id;
    parsed.tasks.push(subtask);

    render(<App readText={async () => JSON.stringify(parsed)} />);
    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("with-subtask.json")] },
    });
    expect(await screen.findByTestId("diagnose-screen")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "3 · Fix" }));
    fireEvent.click(screen.getByRole("tab", { name: /^AGENTS\.md/ }));
    const diffText =
      screen.getByLabelText("AGENTS.md diff").textContent ?? "";
    // Should still have ×1 per finding kind from the single root task, never doubled by subtask
    expect(diffText).toContain("<!-- hindsight: project-rules-absent ×1 -->");
    expect(diffText).not.toContain("×2");
  });

  it("scrolls back to the top when the active step changes", async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));
    expect(await screen.findByTestId("diagnose-screen")).toBeTruthy();

    scrollTo.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "1 · Load" }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
  });

  it("replaces previous files on new upload and assigns Round A and Round B from the new batch", async () => {
    const readText = vi.fn(async () => sampleExport);
    render(<App readText={readText} />);

    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));
    await returnToLoadAfterAnalysis();
    expect(screen.getAllByText("sample-export.json").length).toBeGreaterThan(0);

    const selector = screen.getByLabelText("Select IBM Bob JSON exports or one Claude Code or Codex JSONL session");
    fireEvent.change(selector, { target: { files: [exportFile("custom-a.json")] } });

    await returnToLoadAfterAnalysis();
    expect(screen.getByText("Round A")).toBeTruthy();
    expect(screen.getAllByText("custom-a.json")).toHaveLength(2);
    expect(screen.queryByText("sample-export.json")).toBeNull();
    expect(screen.getByText(/Add a Round B/)).toBeTruthy();

    const dropzone = screen.getByTestId("dropzone");
    fireEvent.dragEnter(dropzone);
    fireEvent.dragLeave(dropzone);
    fireEvent.drop(dropzone, {
      dataTransfer: { files: [exportFile("round-a.json"), exportFile("round-b.json")] },
    });

    await returnToLoadAfterAnalysis();
    expect(screen.getByText("Round A")).toBeTruthy();
    expect(screen.getByText("Round B")).toBeTruthy();
    expect(screen.getAllByText("round-a.json").length).toBeGreaterThan(0);
    expect(screen.getByText("round-b.json")).toBeTruthy();
    expect(screen.queryByText("custom-a.json")).toBeNull();
    expect(screen.getByText(/comparison is enabled/)).toBeTruthy();
    expect(readText).toHaveBeenCalledTimes(3);
  });

  it("opens the file picker synchronously from Add Round B and keeps Round A", async () => {
    const readText = vi.fn(async (file: File) =>
      file.name === "round-b.json" ? roundBExport : sampleExport
    );
    render(<App readText={readText} />);

    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("round-a.json")] },
    });
    await screen.findByTestId("diagnose-screen");

    fireEvent.click(screen.getByRole("button", { name: "4 · Compare" }));
    const fileInput = screen.getByLabelText(
      "Select IBM Bob JSON exports or one Claude Code or Codex JSONL session"
    ) as HTMLInputElement;
    const clickSpy = vi.spyOn(fileInput, "click");

    fireEvent.click(screen.getByRole("button", { name: "Add Round B" }));
    expect(clickSpy).toHaveBeenCalledOnce();

    fireEvent.change(fileInput, { target: { files: [exportFile("round-b.json")] } });
    expect(
      await screen.findByRole("table", { name: "Metrics calculated by Hindsight" })
    ).toBeTruthy();
  });

  it("keeps N files and exposes the three-session capability without inventing a Skill", async () => {
    render(<App readText={async () => sampleExport} />);

    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: {
        files: [exportFile("a.json"), exportFile("b.json"), exportFile("c.json")],
      },
    });

    await returnToLoadAfterAnalysis();
    expect(screen.getByText("Session 3")).toBeTruthy();
    expect(screen.getByText("3 sessions analyzed")).toBeTruthy();
    expect(screen.getByText(/future recurring analyses/)).toBeTruthy();
    expect(screen.queryByText(/Skill recomendada/)).toBeNull();
  });

  it("shows loading while FileReader is pending", async () => {
    let resolveRead: ((value: string) => void) | undefined;
    const pending = new Promise<string>((resolve) => {
      resolveRead = resolve;
    });
    render(<App readText={() => pending} />);

    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("large.json")] },
    });

    expect(screen.getByText(/Analyzing/)).toBeTruthy();
    expect(screen.queryByText(/large.json/)).toBeNull();
    expect(screen.getByText("Not a single byte left your machine.")).toBeTruthy();

    await act(async () => resolveRead?.(sampleExport));
    await returnToLoadAfterAnalysis();
    expect(screen.getByText("Round A")).toBeTruthy();
  });

  it("keeps previous analyses untouched and stays on Load when a batch has any rejected file", async () => {
    const readText = async (file: File): Promise<string> => {
      if (file.name === "existing-a.json") return sampleExport;
      if (file.name === "valid-b.json") return roundBExport;
      if (file.name === "broken.json") return "{";
      return JSON.stringify({ name: "hindsight" });
    };
    render(<App readText={readText} />);

    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("existing-a.json")] },
    });
    await returnToLoadAfterAnalysis();
    expect(screen.getAllByText("existing-a.json")).toHaveLength(2);

    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: {
        files: [
          exportFile("broken.json"),
          exportFile("valid-b.json"),
          exportFile("package.json"),
        ],
      },
    });

    expect(
      await screen.findByText("Valid JSON, but not a Bob session export")
    ).toBeTruthy();
    expect(screen.queryByTestId("diagnose-screen")).toBeNull();
    expect(screen.getByText(/broken\.json/)).toBeTruthy();
    expect(screen.getByText(/package\.json/)).toBeTruthy();
    expect(screen.getAllByText("existing-a.json")).toHaveLength(2);
    expect(screen.queryByText("valid-b.json")).toBeNull();
  });

  it("keeps Round A intact and returns to Load with error when Add Round B receives an invalid file", async () => {
    const readText = async (file: File): Promise<string> => {
      if (file.name === "round-a.json") return sampleExport;
      return "{";
    };
    render(<App readText={readText} />);

    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("round-a.json")] },
    });
    await screen.findByTestId("diagnose-screen");

    fireEvent.click(screen.getByRole("button", { name: "4 · Compare" }));
    const fileInput = screen.getByLabelText(
      "Select IBM Bob JSON exports or one Claude Code or Codex JSONL session"
    ) as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: "Add Round B" }));
    fireEvent.change(fileInput, { target: { files: [exportFile("broken-b.json")] } });

    expect(await screen.findByText(/broken-b\.json/)).toBeTruthy();
    expect(screen.getByTestId("dropzone")).toBeTruthy();
    expect(screen.getAllByText("round-a.json")).toHaveLength(2);
    expect(screen.queryByText("Round B")).toBeNull();
  });

  it("stays on Load when one of the example exports fails validation", async () => {
    render(<App exampleContent={sampleExport} exampleContentB="{" />);
    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));

    expect(await screen.findByText(/rodada-b\.json/)).toBeTruthy();
    expect(screen.queryByTestId("diagnose-screen")).toBeNull();
  });

  it("renders a context-unavailable notice on Diagnose while still showing Findings when no root task has a context breakdown", async () => {
    const noBreakdown = JSON.parse(sampleExport) as {
      tasks: Array<{ task: { costs: { contextWindowBreakdown?: unknown } } }>;
    };
    for (const entry of noBreakdown.tasks) {
      delete entry.task.costs.contextWindowBreakdown;
    }

    render(<App readText={async () => JSON.stringify(noBreakdown)} />);
    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("completed-only.json")] },
    });

    expect(await screen.findByTestId("diagnosis-empty-state")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Tools used from inventory" })).toBeTruthy();
    expect(screen.getByText(/Project rules unavailable/)).toBeTruthy();
    expect(screen.getByText(/Skill usage unavailable/)).toBeTruthy();
    const idle = screen.getByText("Idle tools").closest("article")!;
    expect(idle.textContent).toContain("Estimate unavailable");
    expect(idle.textContent).not.toContain("ESTIMATE");
    fireEvent.click(within(idle).getByRole("button", { name: /See fix/ }));
    expect(screen.getAllByText(/Estimate unavailable/).length).toBeGreaterThan(1);
    expect(screen.queryByRole("tab", { name: /^Skills/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "2 · Diagnose" }));
    expect(
      screen.getByRole("heading", { name: "Context window breakdown unavailable" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "2 · Diagnose" }).getAttribute("aria-current")
    ).toBe("step");
    expect(screen.queryByTestId("dropzone")).toBeNull();
  });

  it("does not claim successful checks without a root task", async () => {
    const raw = JSON.parse(sampleExport) as { tasks: unknown[] };
    raw.tasks = [];
    render(<App readText={async () => JSON.stringify(raw)} />);
    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("empty.json")] },
    });
    expect(await screen.findByText("No root task available")).toBeTruthy();
    expect(screen.queryByText(/Positive outcome/)).toBeNull();
  });

  it("turns read errors into a safe message", async () => {
    render(
      <App readText={async () => Promise.reject(new Error("private details"))} />
    );
    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("unreadable.json")] },
    });

    expect(await screen.findByText(/The file could not be read/)).toBeTruthy();
    expect(screen.queryByText(/private details/)).toBeNull();
  });

  it("renders untrusted filenames as text and never as HTML", async () => {
    const maliciousName = '<script data-xss="yes">alert(1)</script>.json';
    render(<App readText={async () => sampleExport} />);
    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile(maliciousName)] },
    });

    await returnToLoadAfterAnalysis();
    expect(screen.getAllByText(maliciousName).length).toBeGreaterThan(0);
    expect(document.querySelector("script[data-xss='yes']")).toBeNull();
  });

  it("never inserts untrusted export content into the document", async () => {
    const payload = '<script data-export-xss="yes">window.__xss = true</script>';
    const exportWithPayload = JSON.parse(sampleExport) as {
      tasks: Array<{ messages: Array<{ data: { content: string } }> }>;
    };
    exportWithPayload.tasks[0].messages[0].data.content = payload;
    render(<App exampleContent={JSON.stringify(exportWithPayload)} />);

    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));

    expect(await screen.findByTestId("diagnose-screen")).toBeTruthy();
    expect(document.querySelector("script[data-export-xss='yes']")).toBeNull();
    expect(document.body.textContent).not.toContain(payload);
  });

  it("example replaces previous files and clear removes all in-memory state", async () => {
    render(<App readText={async () => sampleExport} />);
    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("private-session.json")] },
    });
    await returnToLoadAfterAnalysis();
    expect(screen.getAllByText("private-session.json").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));
    await returnToLoadAfterAnalysis();
    expect(screen.getAllByText(/sample-export\.json/).length).toBeGreaterThan(0);
    expect(screen.queryByText("private-session.json")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Clear analyses" }));
    expect(screen.queryByLabelText("Analyzed files")).toBeNull();
    expect(screen.getAllByText("no file").length).toBeGreaterThan(0);
  });

  it("does not persist analyses across remounts and supports the ephemeral theme", async () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));
    expect(screen.getByRole("button", { name: "Toggle theme" }).textContent).toBe(
      "Light theme"
    );
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));
    expect(await screen.findByTestId("diagnose-screen")).toBeTruthy();
    first.unmount();

    render(<App />);
    expect(screen.queryByLabelText("Analyzed files")).toBeNull();
    expect(screen.getByRole("button", { name: "Toggle theme" }).textContent).toBe(
      "Dark theme"
    );
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("follows prefers-color-scheme on initial render", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-color-scheme: dark)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );

    render(<App />);
    expect(screen.getByRole("button", { name: "Toggle theme" }).textContent).toBe(
      "Light theme"
    );
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("shows a controlled error when the embedded example is invalid", async () => {
    render(<App exampleContent="" exampleContentB="" />);
    fireEvent.click(screen.getByRole("button", { name: /See an example/ }));

    expect((await screen.findAllByText(/This file is empty/)).length).toBeGreaterThan(0);
    expect(screen.queryByText("Round A")).toBeNull();
  });

  it("ignores an empty selection", async () => {
    render(<App readText={async () => sampleExport} />);
    fireEvent.change(screen.getByLabelText("Select IBM Bob JSON exports or one Claude Code or Codex JSONL session"), {
      target: { files: [] },
    });

    await waitFor(() => expect(screen.queryByLabelText("Analyzed files")).toBeNull());
  });

  it("shows export instructions and distinct Round A / Round B slots on Load", () => {
    render(<App />);
    expect(
      screen.getByRole("heading", { name: "How to export a session from IBM Bob" })
    ).toBeTruthy();
    expect(screen.getByText(/Tasks → Export JSON/)).toBeTruthy();
    expect(screen.getByTestId("slot-round-a")).toBeTruthy();
    expect(screen.getByTestId("slot-round-b")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select Round A" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select Round B" })).toBeTruthy();
  });

  it("defaults context window to empty (pressure unavailable) for uploaded files and computes pressure when filled", async () => {
    render(<App readText={async () => sampleExport} />);
    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("round-a.json")] },
    });
    expect(await screen.findByTestId("diagnose-screen")).toBeTruthy();

    const input = screen.getByTestId("context-window-input") as HTMLInputElement;
    expect(input.value).toBe("");
    expect(screen.queryByTestId("assumed-badge")).toBeNull();
    expect(screen.getByTestId("pressure-label").textContent).toContain(
      "Pressure unavailable"
    );

    fireEvent.change(input, { target: { value: "200000" } });
    // 17584 / 200000 = 8.792% → 8.8%
    expect(screen.getByTestId("pressure-label").textContent).toContain("8.8%");
    expect(screen.getByTestId("pressure-label").textContent).toContain(
      "200k tokens"
    );
    expect(screen.getByTestId("pressure-label").textContent).not.toContain(
      "assumed"
    );

    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByTestId("pressure-label").textContent).toContain(
      "Pressure unavailable"
    );
  });

  it("supports multi-task exports with a Task N of M selector and plural task count", async () => {
    const parsed = JSON.parse(sampleExport) as {
      tasks: Array<{
        task: {
          id: string;
          parentId?: string | null;
          costs: {
            contextWindowBreakdown: {
              loadedSkills?: string[];
              total: number;
              reportedTotal: number;
              breakdown: Record<string, number>;
            };
          };
        };
        messages: unknown[];
      }>;
    };
    const secondTask = JSON.parse(JSON.stringify(parsed.tasks[0])) as (typeof parsed.tasks)[0];
    secondTask.task.id = "second-root-task";
    secondTask.task.parentId = null;
    const user = (secondTask.messages as { data: { role: string; availableTools?: string[] } }[])
      .find(m => m.data.role === "user")!;
    user.data.availableTools = ["read_file"];
    delete secondTask.task.costs.contextWindowBreakdown.loadedSkills;
    secondTask.task.costs.contextWindowBreakdown.total = 5000;
    secondTask.task.costs.contextWindowBreakdown.reportedTotal = 8000;
    parsed.tasks.push(secondTask);

    render(<App readText={async () => JSON.stringify(parsed)} />);
    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("multi-task.json")] },
    });
    expect(await screen.findByTestId("diagnose-screen")).toBeTruthy();

    const selector = screen.getByTestId("task-selector") as HTMLSelectElement;
    expect(screen.getByLabelText("Select task")).toBe(selector);
    expect(selector.options[0].textContent).toContain("Task 1 of 2");
    expect(selector.options[1].textContent).toContain("Task 2 of 2");
    expect(screen.getByTestId("fixed-overhead").textContent).toBe("10,439 tokens");
    expect(screen.getByRole("list", { name: "Tools used from inventory" }).children).toHaveLength(5);

    fireEvent.change(selector, { target: { value: "1" } });
    expect(screen.getByTestId("fixed-overhead").textContent).toBe("5,000 tokens");
    expect(
      screen.getByRole("heading", {
        name: "5,000 tokens of fixed overhead before work begins",
      })
    ).toBeTruthy();

    expect(screen.getByRole("list", { name: "Tools used from inventory" }).textContent).toBe("read_file");
    const blocked = screen.getByText("Skill usage unavailable — loadedSkills was not exported.").closest("article")!;
    expect(blocked.textContent).not.toContain("Positive outcome");
    expect(blocked.querySelector("button")).toBeNull();
    expect(screen.getByTestId("breakdown-tokens-skills").textContent).toBe("1,541 tokens");
    expect(screen.queryByText("Undeclared skill overhead")).toBeNull();
    expect(screen.getByText(/1 unavailable/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "3 · Fix" }));
    expect(screen.getByText(/Task 2.*Skill usage unavailable/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /^Skills/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /View finding/ })[0]);
    expect((screen.getByTestId("task-selector") as HTMLSelectElement).value).toBe("0");
    expect(screen.queryByText(/Skill usage unavailable/)).toBeNull();
    expect(screen.getByRole("list", { name: "Tools used from inventory" }).children).toHaveLength(5);

    // Check plural "2 tasks" in the Load summary card
    fireEvent.click(screen.getByRole("button", { name: "1 · Load" }));
    expect(screen.getByText(/2 tasks ·/)).toBeTruthy();
  });
});

describe("tools used from the selected inventory", () => {
  async function loadInventory(names: string[] | undefined, calls?: string[]) {
    const raw = JSON.parse(sampleExport) as {
      tasks: { messages: { data: {
        role: string;
        availableTools?: string[];
        toolCalls?: { name: string }[];
        toolUsage?: { signature: { isError: boolean } };
      } }[] }[];
    };
    const messages = raw.tasks[0].messages;
    messages.find(m => m.data.role === "user")!.data.availableTools = names;
    if (calls) {
      let i = 0;
      for (const { data } of messages) {
        if (data.role === "assistant") {
          for (const call of data.toolCalls ?? []) call.name = calls[i++] ?? "outside_inventory";
        }
        if (data.toolUsage) data.toolUsage.signature.isError = true;
      }
    }
    render(<App readText={async () => JSON.stringify(raw)} />);
    fireEvent.drop(screen.getByTestId("dropzone"), {
      dataTransfer: { files: [exportFile("inventory.json")] },
    });
    await screen.findByTestId("diagnose-screen");
  }

  it("lists first calls, including failures and unknown tools, without idle candidates", async () => {
    const unsafe = ["private/path", "<b>markup</b>", "x".repeat(65)];
    await loadInventory([...unsafe, "new.tool", "other+tool"], [
      "new.tool", "other+tool", "new.tool", ...unsafe,
    ]);
    const list = screen.getByRole("list", { name: "Tools used from inventory" });
    expect(within(list).getAllByRole("listitem").map(item => item.textContent)).toEqual([
      "new.tool", "other+tool", "[REDACTED]", "[REDACTED]", "[REDACTED]",
    ]);
    expect(screen.getByRole("heading", { name: /Tools used from inventory.*5/ })).toBeTruthy();
    expect(document.querySelector('[data-finding-id^="unused-tool"]')).toBeNull();
    for (const name of [...unsafe, "outside_inventory"]) {
      expect(document.body.textContent).not.toContain(name);
    }
  });

  it("separates a missing inventory from a positive result", async () => {
    await loadInventory(undefined);
    expect(screen.getByText("Tool inventory unavailable")).toBeTruthy();
    expect(screen.getByText(/Idle tools unavailable/)).toBeTruthy();
    expect(screen.queryByText(/No tools from this inventory/)).toBeNull();
  });

  it.each([{ names: [] }, { names: ["uncalled"] }])("reports known empty use (case %#)", async ({ names }) => {
    await loadInventory(names);
    expect(screen.getByText("No tools from this inventory were called")).toBeTruthy();
    expect(screen.queryByText("Tool inventory unavailable")).toBeNull();
  });
});

describe("local JSONL diagnosis", () => {
  const marker = "never-show-this-marker";
  const picker = () => screen.getByLabelText(/Select IBM Bob JSON exports/);
  const session = (data: string) => new File([data], marker + ".jsonl");
  const data = JSON.stringify({ type: "assistant", sessionId: marker, message: { id: marker,
    role: "assistant", model: marker, content: marker, usage: { output_tokens: 3 } } });
  it("selects by structure, hides names during loading and retains diagnosis on failed replacement", async () => {
    render(<App />);
    const input = picker();
    expect(input.getAttribute("accept")).toContain(".jsonl");
    fireEvent.change(input, { target: { files: [new File([data], marker + ".json")] } });
    expect(screen.getByText(/Analyzing/)).toBeTruthy();
    expect(document.body.outerHTML).not.toContain(marker);
    const heading = await screen.findByRole("heading", { name: "Claude Code diagnosis" });
    expect(document.activeElement).toBe(heading);
    expect(document.body.outerHTML).not.toContain(marker);
    expect(screen.getByRole("button", { name: /3 · Fix/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: /4 · Compare/ }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByText("Select another file"));
    fireEvent.change(picker(), { target: { files: [session(marker)] } });
    const errors = await screen.findByLabelText("Rejected files");
    expect(document.activeElement).toBe(errors);
    expect(document.body.outerHTML).not.toContain(marker);
    fireEvent.click(screen.getByText("Return to diagnosis"));
    expect(screen.getByRole("heading", { name: "Claude Code diagnosis" })).toBeTruthy();
  });

  it("rejects mixed and multiple sessions, supports drop and explains partial coverage", async () => {
    render(<App />);
    for (const second of [session(data), exportFile("bob.json")]) {
      fireEvent.drop(screen.getByTestId("dropzone"), { dataTransfer: { files: [session(data), second] } });
      expect(await screen.findByText(/CLI --folder/)).toBeTruthy();
      expect(document.body.outerHTML).not.toContain(marker);
    }
    fireEvent.drop(screen.getByTestId("dropzone"), { dataTransfer: { files: [session(data + "\n{" + marker)] } });
    expect(await screen.findByText("Partial results")).toBeTruthy();
    expect(screen.getByText("Line 2 · truncated")).toBeTruthy();
    expect(document.body.outerHTML).not.toContain(marker);
  });
});

it("opens a replacement session at the top and counts in the singular", async () => {
  const scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);
  const record = (id: string) => JSON.stringify({ type: "user", sessionId: id, message: { role: "user", content: "x" } });
  render(<App />);
  const input = screen.getByLabelText(/Select IBM Bob JSON exports/);
  fireEvent.change(input, { target: { files: [new File([record("a") + "\n" + record("a")], "a.jsonl")] } });
  await screen.findByText(/2 lines · 0 tool calls/);
  scrollTo.mockClear();
  fireEvent.change(input, { target: { files: [new File([record("b")], "b.jsonl")] } });
  await screen.findByText(/1 line · 0 tool calls/);
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
});
