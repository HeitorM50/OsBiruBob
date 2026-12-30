import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseInput } from "./transcript";
import { lineLimit } from "./framing";
import type { TranscriptEvent } from "../domain/types";

const user = '{"type":"user","sessionId":"s","message":{"role":"user","content":"é"}}';
const meta = '{"timestamp":"2026-01-01","type":"session_meta","payload":{"id":"s","source":"cli"}}';
async function parse(text: string | Uint8Array, step = 65536) {
  const bytes = typeof text === "string" ? new TextEncoder().encode(text) : text;
  const events: TranscriptEvent[] = [];
  const issues: unknown[] = [];
  const result = await parseInput(async function* () {
    for (let i = 0; i < bytes.length; i += step) yield bytes.subarray(i, i + step);
  }, { accept: e => events.push(e), issue: (...args) => issues.push(args) });
  return { result, events, issues };
}

it("counts physical lines, isolates damage and splits UTF-8 independently of chunks", async () => {
  const data = "\r\n{}\n{\n" + user + "\r\n" + user;
  const parsed = await parse(data, 1);
  expect(parsed).toEqual(await parse(data));
  expect(parsed.issues).toEqual([["blank", 1], ["unknown", 2], ["malformed", 3]]);
  expect(parsed.events.at(-1)?.at).toEqual({ line: 5 });
  expect((await parse(Buffer.concat([Buffer.from([255, 10]), Buffer.from(user)]))).issues).toEqual([["encoding", 1]]);
  expect((await parse("x".repeat(lineLimit + 1) + "\n" + user)).issues).toEqual([["oversized", 1]]);
});

it("rejects unusable, ambiguous and mixed streams", async () => {
  for (const data of ["", "{}", meta, "\uFEFF" + user, user + "\n" + meta, user + "\n" + user.replace('"s"', '"q"'),
    user.replace("{", '{"version":1,"exportedAt":1,"workspace":"","tasks":[],')])
    await expect(parse(data)).rejects.toThrow();
  for (const name of ["unknown", "empty"]) await expect(parse(readFileSync("fixtures/transcripts/" + name + ".jsonl"))).rejects.toThrow();
  expect((await parse(readFileSync("fixtures/transcripts/cut.jsonl"))).issues).toEqual([["truncated", 2]]);
});

it("recognizes compact and indented Bob independently of suffix", async () => {
  const data = readFileSync("fixtures/sample-export.json", "utf8");
  for (const input of [data, JSON.stringify(JSON.parse(data)), "\uFEFF" + data]) expect((await parse(input)).result.source).toBe("bob");
});

it("distinguishes early metadata from lost root activity", async () => {
  const record = (type: string, payload: object) => JSON.stringify({ timestamp: "2026-01-01", type, payload });
  const developer = record("response_item", { type: "message", role: "developer", content: [] });
  expect((await parse(developer + "\n" + user)).result.source).toBe("claude");
  const early = record("event_msg", { type: "user_message", message: "example" });
  const result = await parse([early, meta, early].join("\n"));
  expect(result.issues).toEqual([["unidentified", 1]]);
  expect(result.events.map(e => e.kind)).toEqual(["metadata", "message"]);
  await expect(parse(user + "\n" + early)).rejects.toThrow("mixed");
  await expect(parse(early + "\n" + meta)).rejects.toThrow("invalid");
});

it("separates files without a conversation from unusable ones", async () => {
  const title = '{"type":"ai-title","sessionId":"s","aiTitle":"x"}';
  await expect(parse(title + '\n{"type":"future"}')).rejects.toThrow("inactive");
  await expect(parse(meta)).rejects.toThrow("inactive");
  await expect(parse(title + "\n{")).rejects.toThrow("invalid");
  await expect(parse('{"type":"future"}')).rejects.toThrow("invalid");
});
