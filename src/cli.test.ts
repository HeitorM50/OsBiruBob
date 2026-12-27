import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { formatReport, runCli, runObserve } from "./cli";

const marker = "private-marker";
const fixture = "fixtures/transcripts/";
const claude = readFileSync(fixture + "claude.jsonl", "utf8");
const codex = readFileSync(fixture + "codex.jsonl", "utf8");

async function run(...args: string[]) {
  let out = "", err = "";
  const exit = await runCli(args, s => out += s, s => err += s);
  expect(out + err).not.toContain(marker);
  return { out, err, exit };
}

describe("transcript CLI", () => {
  it("keeps JSON valid for failures and reports recovery on both surfaces", async () => {
    for (const args of [["--input", marker], ["--folder", marker], ["--folder", marker, "--demo"],
      ["--input", fixture + "unknown.jsonl"], ["--input", fixture + "empty.jsonl"], [marker]]) {
      const result = await run(...args, "--json");
      expect(result.exit).toBe(1);
      expect(JSON.parse(result.out).error).toBeTruthy();
      expect(result.err).toBe("");
    }
    const partial = await run("--input", fixture + "cut.jsonl", "--json");
    expect(partial.exit).toBe(1);
    expect(JSON.parse(partial.out)).toMatchObject({ status: "partial", warnings: [{ line: 2, issue: "truncated" }] });
    expect((await run("--input", fixture + "cut.jsonl")).out).toContain("truncated");
    expect((await run("--compare", fixture + "codex.jsonl", marker)).err).toContain("IBM Bob");
  });

  it("walks in lexical order, isolates links, validates before folding and redacts all output", async () => {
    const dir = mkdtempSync("./cli-check-");
    try {
      const nested = join(dir, "a");
      mkdirSync(nested);
      const file = join(nested, marker + ".jsonl");
      const data = claude.replaceAll("one", marker).replaceAll("alpha", marker)
        .replaceAll("paper", marker).replaceAll("Read", marker).replaceAll('"ok"', JSON.stringify(marker));
      writeFileSync(file, data);
      writeFileSync(join(dir, "b.jsonl"), claude.replaceAll("one", marker));
      writeFileSync(join(dir, "c.jsonl"), codex);
      writeFileSync(join(dir, "d.jsonl"), claude.replaceAll("one", "three").replaceAll("Read", marker + "2").replace(',"cwd":"alpha"', ""));
      writeFileSync(join(dir, "fork.jsonl"), codex.replace('"source"', '"forked_from_id":"f","source"'));
      writeFileSync(join(dir, "child.jsonl"), claude.split("\n")[4]);
      writeFileSync(join(dir, "mixed.jsonl"), claude + codex);
      writeFileSync(join(dir, "ignored.json"), marker);
      mkdirSync(join(dir, ".hidden"));
      writeFileSync(join(dir, ".hidden", "ignored.jsonl"), marker);
      symlinkSync(".", join(dir, "loop"));
      const single = await run("--input", file, "--json");
      expect(single.exit).toBe(0);
      expect(JSON.parse(single.out).calls[0].tool).toBe("other");
      expect((await run("--input", file)).out).toContain("other");
      const result = await run("--folder", dir, "--folder", nested, "--json");
      expect(result.exit).toBe(1);
      expect(JSON.parse(result.out)).toMatchObject({
        status: "partial", files: { accepted: 3, duplicates: 2, missingProject: 1, links: 1, child: 1, fork: 1, rejected: 1 },
        projects: [{ project: 1, calls: 2 }, { project: 2, findings: 1 }, { project: null, calls: 2 }],
        usage: { input: { subtotal: 366, complete: 3 }, cacheCreation: { subtotal: 6, complete: 2 } },
        tools: [{ tool: "other", roots: 2, attempts: 4, unknown: 0 }],
      });
      expect(result.out).not.toMatch(/"line"|"at"|"positions"|"samples"|"ordinal"/);
      expect((await run("--folder", join(dir, "loop"))).exit).toBe(1);
      expect((await run("--folder", nested)).exit).toBe(0);
    } finally { rmSync(dir, { recursive: true }); }
  });

  it("rejects a session with too many retained identities", async () => {
    const dir = mkdtempSync("./cli-check-");
    try {
      const file = join(dir, "wide.jsonl");
      const record = claude.split("\n")[0];
      writeFileSync(file, Array.from({ length: 11000 }, (_, i) => record.replace('"id":"a"', '"id":"' + i + '"')).join("\n"));
      const result = await run("--input", file, "--json");
      expect(JSON.parse(result.out).error).toBe("limit");
    } finally { rmSync(dir, { recursive: true }); }
  });
});

it("rejects symlink roots and charges directory enumeration before retaining paths", async () => {
  const dir = mkdtempSync("./cli-discovery-");
  try {
    const sub = join(dir, "subagents");
    mkdirSync(sub);
    writeFileSync(join(sub, "a.jsonl"), claude);
    writeFileSync(join(dir, "a.jsonl"), codex);
    const folded = await run("--folder", dir, "--json");
    expect(JSON.parse(folded.out).files).toMatchObject({ accepted: 1, skippedDirectories: 1 });
    const mixed = await run("--folder", dir, "--folder", marker, "--json");
    expect(mixed.exit).toBe(1);
    expect(JSON.parse(mixed.out).files).toMatchObject({ accepted: 1, unreadable: 1 });
    const exhausted = await run("--folder", dir, "--folder", "x".repeat(16 * 1024 * 1024), "--json");
    expect(exhausted.exit).toBe(1);
    expect(JSON.parse(exhausted.out)).toMatchObject({ status: "partial", exhausted: true, files: { accepted: 1 } });
  } finally { rmSync(dir, { recursive: true }); }
});

it("exports a closed public schema and keeps unrelated complete folder totals on overflow", async () => {
  const dir = mkdtempSync("./cli-summary-");
  try {
    const path = join(dir, marker + ".JSONL");
    const data = claude.replaceAll(/"output_tokens":[25]/g, '"output_tokens":9007199254740991')
      .replaceAll('"blue"', JSON.stringify(marker)).replaceAll('"a1"', JSON.stringify(marker))
      .replaceAll('"paper"', JSON.stringify(marker)).replaceAll('"Read"', JSON.stringify(marker))
      .replaceAll('"input":{', '"input":{"private-marker":"private-marker",');
    writeFileSync(path, data);
    writeFileSync(join(dir, "other.jsonl"), data.replaceAll("one", "another"));
    const report = JSON.parse((await run("--input", path, "--json")).out);
    expect(Object.keys(report).sort()).toEqual([
      "source", "status", "lines", "usage", "responses", "advances", "verifiedRequests",
      "counts", "warnings", "calls", "samples", "findings", "coverage",
    ].sort());
    expect(Object.keys(report.calls[0]).sort()).toEqual([
      "ordinal", "tool", "at", "result", "terminal", "outcome", "bytes", "lowerBound",
    ].sort());
    expect(Object.keys(report.samples[0]).sort()).toEqual(["ordinal", "at", "input", "cacheRead", "positions"].sort());
    const scan = await run("--folder", dir, "--json");
    expect(scan.exit).toBe(1);
    const summary = JSON.parse(scan.out);
    expect(Object.keys(summary).sort()).toEqual(["status", "files", "exhausted", "usage", "projects", "tools", "waste"].sort());
    expect(summary).toMatchObject({ status: "partial", files: { accepted: 2 },
      usage: { input: { total: 66, complete: 2 }, output: { total: null, subtotal: null, overflow: true } } });
  } finally { rmSync(dir, { recursive: true }); }
});

describe("CLI tool cost", () => {
  it.each([null, 0])("distinguishes missing cost from zero (%s)", (cost) => {
    const raw = JSON.parse(readFileSync("fixtures/sample-export.json", "utf8")) as {
      tasks: { task: { costs: { contextWindowBreakdown?: {
        breakdown: { toolDefinitions: number };
      } } } }[];
    };
    const costs = raw.tasks[0].task.costs;
    if (cost === null) delete costs.contextWindowBreakdown;
    else costs.contextWindowBreakdown!.breakdown.toolDefinitions = cost;
    const result = runObserve(JSON.stringify(raw));
    if (!result.ok) throw new Error(result.message);
    const text = formatReport(result.report);
    expect(text).toContain(cost === null ? "Tool defs  unavailable" : "Tool defs  0 tokens");
    expect(text.includes("Est. tokens/tool")).toBe(cost !== null);
  });
});
