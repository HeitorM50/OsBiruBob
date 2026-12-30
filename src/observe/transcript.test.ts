import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseInput } from "../parser/transcript";
import { TranscriptObserver, Budget } from "./transcript";

const fixture = (name: string) => readFileSync("fixtures/transcripts/" + name + ".jsonl", "utf8");
const claude = fixture("claude"), codex = fixture("codex");
async function inspect(data: string) {
  const observer = new TranscriptObserver();
  const parsed = await parseInput(async function* () { yield Buffer.from(data); }, observer);
  if (parsed.source === "bob") throw new Error();
  return observer.finish(parsed.source, parsed.lines);
}

it("merges split responses independently of calls and excludes sidechains", async () => {
  const report = await inspect(claude);
  expect(report).toMatchObject({ status: "complete", responses: 1, counts: { sidechain: 1 },
    usage: { input: { total: 33 }, cacheRead: { total: 20 }, cacheCreation: { total: 3 }, output: { total: 5 } } });
  expect(report.calls.map(c => c.result)).toEqual([{ line: 3, block: 2 }, { line: 3, block: 1 }]);
  expect(report.samples[0].positions.output).toEqual({ line: 2 });
  expect((await inspect(claude.replaceAll('"cache_creation_input_tokens":3,', ''))).usage).toMatchObject({
    input: { total: null }, cacheCreation: { total: null }, output: { total: 5 } });
  expect((await inspect(claude.replace('"output_tokens":2', '"output_tokens":7'))).usage.output.total).toBeNull();
  expect((await inspect(claude.replace('"output_tokens":2', '"output_tokens":-1'))).usage.output.total).toBe(5);
  expect((await inspect(claude.replace('"input_tokens":10', '"input_tokens":9007199254740991'))).usage.input.total).toBeNull();
});

it("checks cumulative snapshots, preserves valid fields and rejects unresolved roots", async () => {
  const first = codex.split("\n").slice(0, 6).join("\n");
  expect(await inspect(first)).toMatchObject({ advances: 2, status: "complete", usage: {
    input: { total: 200 }, cacheRead: { total: 80 }, output: { total: 20 }, cacheCreation: { total: null } } });
  expect((await inspect(codex)).samples.map(e => e.cacheRead)).toEqual([40, 40, 0]);
  const decreased = await inspect(codex.replace('"input_tokens":300', '"input_tokens":150'));
  expect(decreased.usage.input).toMatchObject({ total: null, subtotal: 200, reason: "invalid" });
  expect(decreased.usage.output.total).toBe(30);
  for (const source of ['{"subagent":{"thread_spawn":{}}}', '"unknown"', '"cli","forked_from_id":"parent"'])
    await expect(inspect(codex.replace('"cli"', source))).rejects.toThrow();
  await expect(inspect(claude.split("\n")[4])).rejects.toThrow("child");
});

it("isolates damaged pairs and bounds retained state", async () => {
  const report = await inspect(claude.replace('{"type":"user"', '{\n{"type":"user"'));
  expect(report.counts).toMatchObject({ malformed: 1, orphan: 2, unfinished: 2 });
  expect(report.usage.input).toMatchObject({ total: null, subtotal: 33 });
  expect(() => new Budget().add("", 262145)).toThrow("limit");
  expect(() => new Budget().add("x".repeat(16 * 1024 * 1024 + 1))).toThrow("limit");
});

it("keeps independent measurements and never sums unsafe input or inconsistent subsets", async () => {
  const split = claude.replaceAll('"cache_creation_input_tokens":3,', "");
  expect((await inspect(split)).usage.plainInput.total).toBe(10);
  const overflow = await inspect(claude.replaceAll('"input_tokens":10', '"input_tokens":9007199254740991'));
  expect(overflow.usage.input.total).toBeNull();
  expect(overflow.counts.overflow).toBe(1);
  const conflict = await inspect(claude.replace('"cwd"', '"requestId":"x","cwd"')
    .replace('"sessionId":"one","message"', '"sessionId":"one","requestId":"y","message"'));
  expect(conflict.counts.conflict).toBe(1);
  expect(conflict.usage.output.total).toBeNull();
  const bad = await inspect(codex.replace('"input_tokens":300', '"input_tokens":300,"reasoning_output_tokens":40'));
  expect(bad.counts.subset).toBe(1);
  expect(bad.usage.reasoning.total).toBeNull();
  expect(bad.usage.output.total).toBe(30);
});

it("distinguishes synthetic fills, verified deltas and explicit cache writes", async () => {
  const meta = codex.split("\n")[0];
  const sample = (total: object, last: object, window?: number) =>
    JSON.stringify({ type: "event_msg", timestamp: "2026-01-01T00:00:00Z", payload: { type: "token_count",
      info: { total_token_usage: total, last_token_usage: last, model_context_window: window } } });
  const first = { input_tokens: 100, cached_input_tokens: 40, output_tokens: 10,
    reasoning_output_tokens: 3, cache_write_input_tokens: 2, total_tokens: 110 };
  const one = sample(first, first);
  const valid = await inspect([meta, one].join("\n"));
  expect(valid.usage).toMatchObject({ input: { total: 100 }, output: { total: 10 }, reasoning: { total: 3 },
    cacheCreation: { total: 2 }, providerTotal: { total: 110 } });
  const fill = sample({ ...first, total_tokens: 500 }, { total_tokens: 390 }, 500);
  const result = await inspect([meta, one, fill].join("\n"));
  expect(result.counts.synthetic).toBe(1);
  expect(result.usage.providerTotal.total).toBeNull();
  expect(result.usage.input.total).toBe(100);
  expect(result.usage.output.total).toBe(10);
  expect(result.samples).toHaveLength(1);
  const beforeRoot = await inspect([one, meta, one].join("\n"));
  expect(beforeRoot).toMatchObject({ status: "partial", counts: { unidentified: 1 }, advances: 1 });
});

it("does not confuse distinct equal-size outputs or lose a pair at an unknown envelope", async () => {
  const duplicate = claude.split("\n")[2].replace('"ok"', '"xx"');
  expect((await inspect(claude + duplicate)).counts.conflict).toBe(1);
  const metadata = await inspect(claude.replace('{"type":"user"', '{"type":"future"}\n{"type":"user"'));
  expect(metadata.status).toBe("complete");
  expect(metadata.calls.map(c => c.outcome)).toEqual(["success", "success"]);
});

it("distinguishes invalid counters from absent ones without discarding valid components", async () => {
  const broken = await inspect(claude.replaceAll('"cache_creation_input_tokens":3', '"cache_creation_input_tokens":1.5'));
  expect(broken.usage).toMatchObject({
    input: { total: null, reason: "invalid" }, cacheCreation: { total: null, reason: "invalid" },
    output: { total: 5 }, plainInput: { total: 10 },
  });
  const invalid = await inspect(codex.replace('"input_tokens":300', '"input_tokens":-1'));
  expect(invalid.usage.input).toMatchObject({ total: null, reason: "invalid", subtotal: 200 });
  expect(invalid.usage.output.total).toBe(30);
  expect(invalid.warnings).toContainEqual({ issue: "invalidCounter", line: 7 });
  const missing = await inspect(codex.replace('"input_tokens":300,', ''));
  expect(missing.usage.input.reason).toBe("incomplete");
});

it("keeps usage measured before and after Codex refills its window", async () => {
  const sample = (total: object, last: object, window?: number) =>
    JSON.stringify({ type: "event_msg", timestamp: "2026-01-01T00:00:00Z", payload: { type: "token_count",
      info: { total_token_usage: total, last_token_usage: last, model_context_window: window } } });
  const use = (input: number, output: number, total = input + output) =>
    ({ input_tokens: input, cached_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 0, total_tokens: total });
  const report = await inspect([codex.split("\n")[0], sample(use(100, 10), use(100, 10)),
    sample(use(0, 0, 500), use(0, 0, 390), 500), sample(use(50, 5, 555), use(50, 5)),
    sample(use(70, 8, 578), use(20, 3))].join("\n"));
  expect(report.usage).toMatchObject({ input: { total: 170 }, output: { total: 18 }, providerTotal: { total: null } });
  expect(report.counts).toEqual({ synthetic: 1 });
  expect(report.samples).toHaveLength(3);
});

it("reads the local shell tool as a call", async () => {
  const item = (payload: object) => JSON.stringify({ timestamp: "2026-01-01T00:00:00Z", type: "response_item", payload });
  const report = await inspect([codex.split("\n")[0],
    item({ type: "local_shell_call", call_id: "l", status: "completed", action: { type: "exec", command: ["ls"] } }),
    item({ type: "function_call_output", call_id: "l", output: "ok" })].join("\n"));
  expect(report).toMatchObject({ status: "complete", counts: {}, calls: [{ tool: "other", result: { line: 3 } }] });
});
