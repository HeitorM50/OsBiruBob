import { parseInput } from "./parser/transcript";
import { type Reader, InputError } from "./parser/framing";
import { TranscriptObserver } from "./observe/transcript";
import { publicTranscript } from "./diagnose/transcript";

export async function readSession(read: Reader, allowBob = true) {
  const observer = new TranscriptObserver();
  const input = await parseInput(read, observer, allowBob);
  if (input.source === "bob") return input;
  const report = observer.finish(input.source, input.lines);
  return { source: input.source, session: input.session, report: publicTranscript(report) };
}

const descriptions: Record<InputError["code"], string> = {
  bom: "Remove the byte order mark and save as UTF-8.",
  mixed: "Conflicting formats. Select one session.",
  identity: "Multiple root identities. Select one session.",
  empty: "Empty file. Select a session with recorded activity.",
  invalid: "No usable session. Select a Bob JSON export or a Claude Code or Codex JSONL session.",
  inactive: "This file has no conversation. Select a session with recorded activity.",
  child: "Subagent activity is excluded. Select a root session.",
  fork: "Fork history cannot be separated. Select the original session.",
  provenance: "Cannot verify the root source. Select a supported root session.",
  limit: "Analysis stopped at the retained state limit.",
  unreadable: "Cannot read input. Check access and select a regular file or directory.",
  bobOnly: "Comparison requires two IBM Bob exports.",
};

export function describeError(error: unknown) {
  const { code, line } = error instanceof InputError ? error : new InputError("unreadable");
  return { error: code, message: descriptions[code], line };
}
