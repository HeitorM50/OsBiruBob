import { describe, it, expect } from "vitest";
import { parseInput } from "../parser/transcript";
import { TranscriptObserver } from "../observe/transcript";
import { publicTranscript } from "./transcript";

const stamp = "2026-01-01T00:00:00Z";
const root = "sensitive-marker";
const meta = { type: "session_meta", payload: { id: root, source: "cli", cwd: root }, timestamp: stamp };
const header = (code: number) => 'Chunk ID: abc123\nWall time: 0.25 seconds\nProcess exited with code ' + code + '\nOriginal token count: 5\nOutput:\n';
const item = (payload: object) => ({ timestamp: stamp, type: "response_item", payload });
const event = (payload: object) => ({ timestamp: stamp, type: "event_msg", payload });
const msg = (role: string, id: string, content: unknown[], extra = {}) =>
  ({ type: role, sessionId: root, message: { role, id, content, ...extra } });

async function inspect(records: object[]) {
  const observer = new TranscriptObserver();
  const result = await parseInput(async function* () {
    yield Buffer.from(records.map(r => JSON.stringify(r)).join("\n"));
  }, observer);
  if (result.source === "bob") throw new Error();
  const report = publicTranscript(observer.finish(result.source, result.lines));
  expect(JSON.stringify(report)).not.toContain(root);
  return report;
}

for (const claude of [true, false]) describe(claude ? "Claude" : "Codex", () => {
  const start = claude ? [] : [meta];
  const read = claude ? "Read" : "read_file";
  const shell = claude ? "Bash" : "exec_command";
  const args = { file_path: root, [root]: [1, 2] };
  function attempt(id: string, name = read, input: object = args, error?: boolean, output = root) {
    if (claude) return [
      msg("assistant", id, [{ type: "tool_use", id, name, input }]),
      msg("user", id, [{ type: "tool_result", tool_use_id: id, content: output, is_error: error }]),
    ];
    return [
      item({ type: "function_call", call_id: id, name, arguments: JSON.stringify(input) }),
      item({ type: "function_call_output", call_id: id, output:
        error === undefined ? output : header(error ? 1 : 0) + output }),
    ];
  }

  it("groups equivalent separated reads and suppresses edits, range changes and parallel calls", async () => {
    const a = attempt("a"), b = attempt("b", read, { [root]: [1, 2], file_path: root });
    const report = await inspect([...start, ...a, ...b, ...b]);
    expect(report.findings).toMatchObject([{ kind: "redundant-read", confidence: claude ? "medium" : "low",
      metric: { unit: "repeats", value: 1 }, positions: [{ line: 1 + start.length }, {}, {}, {}] }]);
    for (const rows of [[...a, ...attempt("c", shell), ...b], [a[0], b[0], b[1], a[1]],
      [...a, ...attempt("b", read, { ...args, offset: 1 })], [...a, { type: "new" }, ...b]])
      expect((await inspect([...start, ...rows])).findings).toEqual([]);
  });

  it("counts failures and retry chains independently and ignores fake status in the body", async () => {
    const a = attempt("a", shell, args, true);
    const b = attempt("b", shell, args, true);
    const c = attempt("c", shell, args, true);
    const report = await inspect([...start, ...a, ...b, ...c, ...c]);
    expect(report.findings).toMatchObject([
      { kind: "always-failing-tool", confidence: "high", metric: { value: 3, unit: "failures", attempts: 3 } },
      { kind: "retry-after-error", confidence: "medium", metric: { value: 2, unit: "retries" } },
    ]);
    expect((await inspect([...start, ...a, ...b, ...attempt("c", shell)])).findings).toHaveLength(1);
    expect((await inspect([...start, ...a, ...attempt("b", shell, {}, false)])).findings).toEqual([]);
    expect((await inspect([...start, ...attempt("a", shell, args, false, header(1)), ...b])).findings).toEqual([]);
    expect((await inspect([...start, a[0], b[0], b[1], a[1]])).findings).toEqual([]);
    expect((await inspect([...start, ...a, ...attempt("b", shell, args, false)])).findings[0].positions).toHaveLength(4);
  });

  it("counts decoded bytes once and keeps unknown names private", async () => {
    const text = "é".repeat(32767);
    const pair = attempt("b", root, args, undefined, text + "é");
    const report = await inspect([...start, ...attempt("a", root, args, undefined, text + "a"), ...pair, ...pair]);
    expect(report.findings).toMatchObject([{ kind: "large-tool-output", tool: "other", confidence: "high",
      metric: { unit: "bytes", threshold: 65536, value: 65536 }, positions: [{ line: 4 + start.length }] }]);
    expect(report.coverage.find(r => r.kind === "always-failing-tool")?.findings).toBeNull();
  });

  it("only compares verified usage within one model and epoch", async () => {
    const model = (name: string) => ({ timestamp: stamp, type: "turn_context", payload: { model: name } });
    function usage(first: boolean, name: string, cached?: number) {
      if (claude) return [msg("assistant", first ? "a" : "b", [], { model: name, usage: {
        input_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: cached, output_tokens: 5 } })];
      return [model(name), event({ type: "token_count", info: {
        total_token_usage: { input_tokens: first ? 50 : 100, cached_input_tokens: 20, output_tokens: first ? 5 : 10 },
        last_token_usage: { input_tokens: 50, cached_input_tokens: cached, output_tokens: 5 },
      } })];
    }
    const a = usage(true, root, 20), b = usage(false, root, 0);
    const boundary = claude ? { type: "system", subtype: "compact_boundary" } :
      { timestamp: stamp, type: "compacted", payload: {} };
    expect((await inspect([...start, ...a, ...b, ...b])).findings).toMatchObject([
      { kind: "cache-interruption", confidence: "medium", metric: { unit: "tokens", previous: 20, value: 0 } },
    ]);
    for (const next of [usage(false, root), usage(false, "different", 0), [boundary, ...b]])
      expect((await inspect([...start, ...a, ...next])).findings).toEqual([]);
  });
});

it("matches terminal evidence by ID and rejects contradictory status", async () => {
  const call = item({ type: "function_call", name: "exec_command", call_id: root, arguments: "{}" });
  const terminal = event({ type: "exec_command_end", call_id: root, exit_code: -1, status: "failed" });
  const output = (text: string) => item({ type: "function_call_output", call_id: root, output: text });
  expect((await inspect([meta, call, terminal, output("ok")])).calls[0].outcome).toBe("failure");
  expect((await inspect([meta, call, terminal, output(header(0))])).calls[0].outcome).toBe("unknown");
  expect((await inspect([meta, call, output("noise" + header(2))])).calls[0].outcome).toBe("unknown");
});

it("compares custom input exactly and measures mixed block output as a lower bound", async () => {
  const pair = (id: string, input: string) => [
    item({ type: "custom_tool_call", name: "apply_patch", call_id: id, input }),
    event({ type: "exec_command_end", call_id: id, status: "failed", exit_code: 2 }),
    item({ type: "custom_tool_call_output", call_id: id, output: [
      { type: "input_text", text: "x".repeat(65536) }, { type: "image", data: root },
    ] }),
  ];
  const report = await inspect([meta, ...pair("a", root), ...pair("b", root), ...pair("c", root + " ")]);
  expect(report.findings.filter(f => f.kind === "retry-after-error")).toMatchObject([{ metric: { value: 1 } }]);
  expect(report.findings[0].metric.lowerBound).toBe(true);
  expect(report.calls).toHaveLength(3);
});

it("keeps private labels independent and does not diagnose all-failure across damage", async () => {
  const pairs = [1, 2, 3].flatMap(i => [
    msg("assistant", String(i), [{ type: "tool_use", id: String(i), name: i === 3 ? root + "x" : root, input: { i } }]),
    msg("user", String(i), [{ type: "tool_result", tool_use_id: String(i), content: "", is_error: true }]),
  ]);
  expect((await inspect(pairs)).findings).toEqual([]);
  const damaged = [msg("user", root, [{ type: "tool_result" }]),
    ...pairs.slice(0, 4), msg("assistant", "3", [{ type: "tool_use", id: "3", name: root, input: {} }]), pairs[5]];
  expect((await inspect(damaged)).findings).toEqual([]);
});

it("requires structured reads and keeps custom and function arguments separate", async () => {
  const custom = (id: string, name: string) => [
    item({ type: "custom_tool_call", name, call_id: id, input: "{}" }),
    item({ type: "custom_tool_call_output", call_id: id, output: "ok" }),
  ];
  const reads = await inspect([meta, ...custom("a", "read_file"), ...custom("b", "read_file")]);
  expect(reads.findings).toEqual([]);
  const mixed = await inspect([meta, ...custom("a", root),
    event({ type: "exec_command_end", call_id: "a", status: "failed", exit_code: 3 }),
    item({ type: "function_call", call_id: "b", name: root, arguments: "{}" }),
    event({ type: "exec_command_end", call_id: "b", status: "completed", exit_code: 0 })]);
  expect(mixed.findings).toEqual([]);
});

it("does not forget a concurrent write after unknown activity", async () => {
  const read = (id: string) => [
    item({ type: "function_call", call_id: id, name: "read_file", arguments: '{"file_path":"f"}' }),
    item({ type: "function_call_output", call_id: id, output: "ok" }),
  ];
  const pending = item({ type: "function_call", call_id: "w", name: "exec_command", arguments: "{}" });
  const finished = item({ type: "function_call_output", call_id: "w", output: header(0) });
  const report = await inspect([meta, pending, { type: "future" }, ...read("a"), ...read("b"), finished]);
  expect(report.findings).toEqual([]);
});

const visit = (id: string, name: string, input: object, error?: boolean | null) => [
  msg("assistant", id, [{ type: "tool_use", id, name, input }]),
  msg("user", id, [{ type: "tool_result", tool_use_id: id, content: "ok", ...(error === undefined ? {} : { is_error: error }) }]),
];
const open = (id: string, file: string) => visit(id, "Read", { file_path: file });

it("finds repeats among alternating reads until something may have changed a file", async () => {
  const start = [...open("1", "a"), ...open("2", "b")], again = [...open("3", "a"), ...open("4", "b")];
  const report = await inspect([...start, ...again]);
  expect(report.findings).toMatchObject([
    { kind: "redundant-read", metric: { value: 1 }, positions: [{ line: 1 }, { line: 2 }, { line: 5 }, { line: 6 }] },
    { kind: "redundant-read", metric: { value: 1 } },
  ]);
  const edited = { type: "attachment", attachment: { type: "edited_text_file" } };
  for (const change of [visit("w", "Edit", {}), [edited], [{ type: "future" }]])
    expect((await inspect([...start, ...change, ...again])).findings).toEqual([]);
});

it("keeps comparing across bookkeeping records", async () => {
  const notes = [{ type: "attachment", attachment: { type: "hook_success" } }, { type: "last-prompt" },
    { type: "system", subtype: "turn_duration" }];
  const usage = (cached: number) => ({ model: "m", usage: { input_tokens: 50, cache_creation_input_tokens: 0,
    cache_read_input_tokens: cached, output_tokens: 5 } });
  const report = await inspect([...visit("1", "Edit", {}, true), ...notes, ...visit("2", "Edit", {}), ...notes,
    msg("assistant", "3", [], usage(20)), ...notes, msg("assistant", "4", [], usage(0))]);
  expect(report.counts).toEqual({});
  expect(report.findings.map(f => f.kind).sort()).toEqual(["cache-interruption", "retry-after-error"]);
});

it("treats an omitted is_error as success and other values as unknown", async () => {
  const outcome = async (error?: null) => (await inspect(visit("1", "Edit", {}, error))).calls[0].outcome;
  expect(await outcome()).toBe("success");
  expect(await outcome(null)).toBe("unknown");
});

it("breaks Codex reads, but not usage, on completed commands", async () => {
  const read = (id: string) => [item({ type: "function_call", call_id: id, name: "read_file", arguments: '{"file_path":"f"}' }),
    item({ type: "function_call_output", call_id: id, output: "ok" })];
  const done = (type: string) => event({ type: "item_completed", item: { type } });
  expect((await inspect([meta, ...read("a"), done("Reasoning"), ...read("b")])).findings).toHaveLength(1);
  expect((await inspect([meta, ...read("a"), done("CommandExecution"), ...read("b")])).findings).toEqual([]);
});
