// Opt-in synthetic check. Preload this same file in the measured CLI process.
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const assert = require("node:assert/strict");

if (require.main !== module) {
  process.once("exit", () => process.stderr.write(String(process.resourceUsage().maxRSS)));
} else {
  for (const source of ["claude", "codex"]) check(source);
}

function check(source) {
  const file = "dist/stress-" + source + ".jsonl";
  const n = 1000;
  const fd = fs.openSync(file, "wx");
  try {
    const write = record => fs.writeFileSync(fd, JSON.stringify(record) + "\n");
    const rollout = (type, payload) => write({ timestamp: "2026-01-01T00:00:00Z", type, payload });
    const item = payload => rollout("response_item", payload);
    const message = (role, data) => write({ type: role, sessionId: "example", message: { role, ...data } });
    const usage = i => ({ input_tokens: 10 * i, cached_input_tokens: i, output_tokens: 2 * i });
    if (source === "codex") {
      rollout("session_meta", { id: "example", source: "cli" });
      rollout("turn_context", { model: "example" });
    }
    const text = "é".repeat(500000);
    for (let i = 1; i <= n; i++) {
      const id = String(i);
      const output = text + id;
      if (source === "claude") {
        message("assistant", { id, model: "example",
          usage: { input_tokens: 8, cache_read_input_tokens: 1, cache_creation_input_tokens: 1, output_tokens: 2 },
          content: [{ type: "tool_use", name: "Read", input: { file_path: id }, id }] });
        message("user", { content: [{ type: "tool_result", tool_use_id: id, is_error: false, content: output }] });
      } else {
        rollout("event_msg", { type: "token_count", info: { total_token_usage: usage(i), last_token_usage: usage(1) } });
        item({ type: "function_call", call_id: id, name: "read_file", arguments: JSON.stringify({ file_path: id }) });
        item({ type: "function_call_output", call_id: id, output });
      }
    }
    const bytes = fs.fstatSync(fd).size;
    const result = spawnSync(process.execPath,
      ["--max-old-space-size=256", "--require", __filename, "dist/cli.js", "--input", file, "--json"],
      { timeout: 120000, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    const peakKiB = Number(result.stderr);
    console.log({ source, node: process.version, bytes, peakKiB, exit: result.status, signal: result.signal });
    assert.equal(result.status, 0);
    const report = JSON.parse(result.stdout);
    assert.equal(report.source, source);
    assert.equal(report.status, "complete");
    assert.equal(report.warnings.length, 0);
    assert.equal(report.samples.length, n);
    assert.equal(report.calls.length, n);
    assert.equal(report.findings.length, n);
    assert.equal(report.lines, source === "claude" ? n * 2 : n * 3 + 2);
    assert.equal(report.findings.at(-1).positions[0].line, report.lines);
    assert.equal(report.findings.at(-1).metric.value, 1000004);
    assert.equal(report.usage.input.total, n * 10);
    assert.equal(report.usage.cacheRead.total, n);
    assert.equal(report.usage.cacheCreation.total, source === "claude" ? n : null);
    assert.equal(report.usage.output.total, n * 2);
    assert.equal(report.usage.input.contributors, n);
    assert.equal(report.usage.input.eligible, n);
    console.log({ lines: report.lines, calls: report.calls.length, findings: report.findings.length, input: report.usage.input });
    assert.ok(bytes >= 1e9 && peakKiB > 0 && peakKiB * 1024 < 5e8);
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(file);
  }
}
