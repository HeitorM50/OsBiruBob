import { parseSession } from "./index";
import { stableHash } from "../domain/hash";
import type { EventData, Issue, Metric, Outcome, SourceSession, TranscriptEvent, TranscriptSource, Vector } from "../domain/types";
import { bobCandidate, frame, InputError, type Reader } from "./framing";

type Fields = Record<string, unknown>;
const object = (x: unknown): x is Fields => !!x && typeof x === "object" && !Array.isArray(x);
const string = (x: unknown) => typeof x === "string" && x.trim() ? x : null;
const count = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
const encoder = new TextEncoder();

function usage(data: unknown, claude = false): { vector: Vector; invalidFields: Metric[] } {
  const v = object(data) ? data : {};
  const invalidFields: Metric[] = [];
  function field(key: Metric, raw: unknown) {
    const value = count(raw);
    if (raw != null && value === null) invalidFields.push(key);
    return value;
  }
  const vector = {
    input: claude ? null : field("input", v.input_tokens),
    plainInput: claude ? field("plainInput", v.input_tokens) : null,
    cacheRead: field("cacheRead", claude ? v.cache_read_input_tokens : v.cached_input_tokens),
    cacheCreation: field("cacheCreation", claude ? v.cache_creation_input_tokens : v.cache_write_input_tokens),
    output: field("output", v.output_tokens),
    reasoning: claude ? null : field("reasoning", v.reasoning_output_tokens),
    providerTotal: claude ? null : field("providerTotal", v.total_tokens),
  };
  return { vector, invalidFields };
}

function canonical(value: unknown, depth = 0): string {
  if (depth > 64 || (typeof value === "number" && !Number.isFinite(value))) throw new Error();
  if (Array.isArray(value)) return "[" + value.map(v => canonical(v, depth + 1)).join(",") + "]";
  if (!object(value)) return JSON.stringify(value);
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k], depth + 1)).join(",") + "}";
}

function argumentsKey(value: unknown, encoded: boolean, name: string) {
  try {
    if (encoded && typeof value !== "string") return null;
    const args: unknown = encoded ? JSON.parse(value as string) : value;
    if (!object(args)) return null;
    if (name === "Read" || name === "read_file") {
      if (!string(args.file_path)) return null;
      for (const field of ["offset", "limit", "start_line", "end_line"]) {
        if (field in args && count(args[field]) === null) return null;
      }
    }
    return canonical(args);
  } catch { return null; }
}

function size(content: unknown) {
  if (typeof content === "string")
    return { bytes: encoder.encode(content).length, lowerBound: false, fingerprint: stableHash(content) };
  let bytes: number | null = null;
  let lowerBound = false;
  if (Array.isArray(content)) for (const part of content) {
    if (object(part) && (part.type === "text" || part.type === "output_text" || part.type === "input_text") && typeof part.text === "string")
      bytes = (bytes ?? 0) + encoder.encode(part.text).length;
    else lowerBound = true;
  }
  return { bytes, lowerBound, fingerprint: stableHash(JSON.stringify(content) ?? "") };
}

function header(text: unknown): Outcome {
  if (typeof text !== "string") return "unknown";
  const match = /^(?:Chunk ID: [a-zA-Z0-9_-]+\r?\n)?Wall time: \d+(?:\.\d+)? seconds\r?\nProcess exited with code ([+-]?\d+)\r?\n(?:Original token count: \d+\r?\n)?Output:(?:\r?\n|$)/.exec(text);
  if (!match || !Number.isSafeInteger(Number(match[1]))) return "unknown";
  return Number(match[1]) === 0 ? "success" : "failure";
}

function claudeRecord(r: Fields) {
  return (r.type === "assistant" || r.type === "user") && string(r.sessionId) &&
    object(r.message) && r.message.role === r.type &&
    (typeof r.message.content === "string" || Array.isArray(r.message.content));
}

function codexRecord(r: Fields) {
  if (!string(r.timestamp) || !object(r.payload)) return false;
  if (r.type === "session_meta") return !!string(r.payload.id);
  const p = r.payload;
  if (r.type === "event_msg") {
    if (p.type === "token_count") return p.info === null || object(p.info);
    if (p.type === "exec_command_end") return !!string(p.call_id);
    return (p.type === "user_message" || p.type === "agent_message") && typeof p.message === "string";
  }
  if (r.type !== "response_item") return false;
  if (p.type === "message") return (p.role === "user" || p.role === "assistant") &&
    (Array.isArray(p.content) || typeof p.content === "string");
  return typeof p.type === "string" &&
    ["function_call", "local_shell_call", "custom_tool_call", "function_call_output", "custom_tool_call_output"].includes(p.type);
}

function bob(r: Fields) {
  return typeof r.version === "number" && typeof r.exportedAt === "number" &&
    typeof r.workspace === "string" && Array.isArray(r.tasks);
}

// Bookkeeping records seen in saved sessions. They carry no message, call or
// result, so they cannot separate two comparable events. Anything not listed
// still counts as unknown activity.
const claudeMetadata: ReadonlySet<unknown> = new Set(["progress", "file-history-snapshot", "file-history-delta",
  "queue-operation", "summary", "last-prompt", "mode", "permission-mode", "ai-title", "custom-title",
  "agent-name", "tools-used", "call-started", "cost-state", "session-owner", "bridge-session", "frame-link",
  "derived-from", "api-request", "api-request-blob", "api-request-route", "api-request-shape",
  "data-flow-records", "atis-latch", "curious-sprout", "artifact-autoreact-ledger", "artifact-comment-monitor"]);
const claudeSystemMetadata: ReadonlySet<unknown> = new Set(["stop_hook_summary", "turn_duration", "away_summary",
  "informational", "bridge_status"]);
const codexEventMetadata: ReadonlySet<unknown> = new Set(["task_started", "task_complete", "agent_reasoning",
  "exec_command_begin", "turn_started", "turn_complete", "thread_settings_applied"]);
const codexItemMetadata: ReadonlySet<unknown> = new Set(["reasoning", "ghost_snapshot", "additional_tools",
  "configuration_update"]);
// Completed items repeat work already saved as response items. Commands and
// edits may still have changed a file between two reads.
const codexInertItems: ReadonlySet<unknown> = new Set(["Reasoning", "AgentMessage", "UserMessage", "ImageView"]);

type Emit = (event: EventData, block?: number) => void;
function claude(r: Fields, emit: Emit) {
  const message = r.message as Fields;
  const response = string(message.id);
  if (r.type === "assistant") {
    const { vector, invalidFields } = usage(message.usage, true);
    emit({ kind: "response", id: response, request: string(r.requestId),
      model: string(message.model), usage: vector, invalidFields });
  } else emit({ kind: "message" });
  if (!Array.isArray(message.content)) return;
  message.content.forEach((part: unknown, index: number) => {
    const block = index + 1;
    if (!object(part)) return emit({ kind: "issue", issue: "invalid" }, block);
    if (part.type === "tool_use" && r.type === "assistant") {
      const id = string(part.id), name = string(part.name);
      if (!id || !name) return emit({ kind: "issue", issue: id ? "invalid" : "missingId" }, block);
      emit({ kind: "call", id, name, response, args: argumentsKey(part.input, false, name), custom: false }, block);
    } else if (part.type === "tool_result" && r.type === "user") {
      const id = string(part.tool_use_id);
      if (!id) return emit({ kind: "issue", issue: "missingId" }, block);
      emit({ kind: "result", id, ...size(part.content), custom: false,
        // The API defines is_error as optional, with false as its default.
        outcome: part.is_error === true ? "failure" : part.is_error === false || part.is_error === undefined ? "success" : "unknown" }, block);
    }
  });
}

function codex(type: unknown, p: Fields, emit: Emit) {
  const id = string(p.call_id);
  if (type === "turn_context") return emit({ kind: "model", model: string(p.model) });
  if (type === "compacted" || p.type === "context_compacted") return emit({ kind: "boundary" });
  if (type === "event_msg") {
    if (p.type === "token_count") {
      if (p.info === null) return;
      if (!object(p.info) || !object(p.info.total_token_usage)) return emit({ kind: "issue", issue: "invalid" });
      const { vector: total, invalidFields } = usage(p.info.total_token_usage);
      const last = usage(p.info.last_token_usage).vector;
      const window = count(p.info.model_context_window);
      if (Object.values(total).every(v => v === null)) return emit({ kind: "issue", issue: "invalid" });
      // A context fill can advance only the provider total, without a request.
      const synthetic = window !== null && window > 0 && total.providerTotal === window &&
        (total.input === null || total.output === null || total.input + total.output !== window ||
          (last.input === 0 && last.output === 0 && (last.providerTotal ?? 0) > 0));
      return emit({ kind: "snapshot", total, last, synthetic, invalidFields });
    }
    if (p.type === "exec_command_end") {
      if (!id) return emit({ kind: "issue", issue: "missingId" });
      const code = p.exit_code;
      const valid = typeof code === "number" && Number.isSafeInteger(code);
      return emit({ kind: "terminal", id, outcome: valid && code === 0 && p.status === "completed" ? "success" :
        valid && code !== 0 && p.status === "failed" ? "failure" : "unknown" });
    }
    if (p.type === "user_message" || p.type === "agent_message") {
      return emit(typeof p.message === "string" ? { kind: "message" } : { kind: "issue", issue: "invalid" });
    }
    if (codexEventMetadata.has(p.type)) return;
    if (p.type === "item_completed" && object(p.item) && typeof p.item.type === "string")
      return codexInertItems.has(p.item.type) ? undefined : emit({ kind: "activity" });
  }
  if (type === "response_item") {
    if (p.type === "message") {
      if ((p.role === "user" || p.role === "assistant") && (Array.isArray(p.content) || typeof p.content === "string"))
        return emit({ kind: "message" });
      if (p.role === "developer" || p.role === "system") return;
      return emit({ kind: "issue", issue: "invalid" });
    }
    if (codexItemMetadata.has(p.type)) return;
    if (p.type === "local_shell_call") {
      if (!id) return emit({ kind: "issue", issue: "missingId" });
      return emit({ kind: "call", id, name: "local_shell", response: null, custom: false,
        args: argumentsKey(p.action, false, "local_shell") });
    }
    if (p.type === "function_call" || p.type === "custom_tool_call") {
      const name = string(p.name);
      if (!id || !name) return emit({ kind: "issue", issue: id ? "invalid" : "missingId" });
      const custom = p.type === "custom_tool_call";
      emit({ kind: "call", id, name, response: null, custom, args: custom ?
        typeof p.input === "string" ? p.input : null : argumentsKey(p.arguments, true, name) });
      return;
    }
    if (p.type === "function_call_output" || p.type === "custom_tool_call_output") {
      if (!id) return emit({ kind: "issue", issue: "missingId" });
      return emit({ kind: "result", id, custom: p.type === "custom_tool_call_output",
        ...size(p.output), outcome: header(p.output) });
    }
  }
  emit({ kind: "issue", issue: "unknown" });
}

export interface TranscriptSink {
  accept(event: TranscriptEvent): void;
  issue(issue: Issue, line: number): void;
}

export async function parseInput(read: Reader, sink: TranscriptSink, allowBob = true) {
  if (allowBob) {
    const raw = await bobCandidate(read);
    if (raw !== null) {
      let value: unknown;
      try { value = JSON.parse(raw); } catch { throw new InputError("invalid"); }
      if (object(value) && bob(value)) {
        if (claudeRecord(value) || codexRecord(value)) throw new InputError("mixed");
        const parsed = parseSession(raw);
        if (!parsed.ok) throw new InputError("invalid");
        return { source: "bob" as const, session: parsed.value };
      }
    }
  }

  let source: TranscriptSource | undefined;
  let root: string | null = null, cwd: string | null = null;
  let child = false, active = false, damaged = false, metadata = false;
  const lines = await frame(read, (line, value, damage) => {
    const issue = (kind: Issue) => {
      if (kind !== "blank" && kind !== "sidechain" && kind !== "unknown") damaged = true;
      sink.issue(kind, line);
    };
    if (damage) return issue(damage);
    if (!object(value)) return issue("invalid");
    const r = value;
    const isClaude = claudeRecord(r);
    const isCodex = codexRecord(r);
    if (bob(r)) throw new InputError("mixed", line);
    const recognized = isClaude ? "claude" : isCodex ? "codex" : undefined;
    if (source && recognized && recognized !== source) throw new InputError("mixed", line);
    if (recognized) source = recognized;
    const stamp = typeof r.timestamp === "string" ? Date.parse(r.timestamp) : NaN;
    const emit: Emit = (event, block) => {
      if (event.kind === "issue") return issue(event.issue);
      if (event.kind === "message" || event.kind === "response" || event.kind === "snapshot" || event.kind === "call") active = true;
      if (source) sink.accept({ ...event, source, time: Number.isFinite(stamp) ? stamp : null,
        at: block ? { line, block } : { line } });
    };
    function identify(id: string, project: unknown) {
      if (root && id !== root) throw new InputError("identity", line);
      root = id;
      cwd ??= string(project);
      emit({ kind: "metadata", root, cwd });
    }
    if (isClaude) {
      if (r.isSidechain === true || (string(r.agentId) && r.isSidechain !== false)) {
        child = true;
        return issue("sidechain");
      }
      if (r.isSidechain !== undefined && r.isSidechain !== false) return issue("invalid");
      identify(r.sessionId as string, r.cwd);
      return claude(r, emit);
    }
    if (r.type === "assistant" || r.type === "user") return issue("invalid");
    if (r.type === "system" && r.subtype === "compact_boundary") return emit({ kind: "boundary" });
    if (source !== "codex" && (claudeMetadata.has(r.type) ||
      (r.type === "system" && claudeSystemMetadata.has(r.subtype)) ||
      (r.type === "attachment" && object(r.attachment)))) {
      metadata = true;
      // The file changed outside the session, so an earlier read is stale.
      if (object(r.attachment) && r.attachment.type === "edited_text_file") emit({ kind: "activity" });
      return;
    }
    if (source === "codex" && (r.type === "token_usage_record" || r.type === "world_state")) return;
    if (r.type === "session_meta" && isCodex && object(r.payload)) {
      const p = r.payload;
      if (root && root !== p.id) throw new InputError("identity", line);
      if ((object(p.source) && "subagent" in p.source) || p.source === "subagent") throw new InputError("child", line);
      if (p.forked_from_id != null || p.forked_from != null) throw new InputError("fork", line);
      if (typeof p.source !== "string" || !["cli", "vscode", "exec", "appServer", "app_server"].includes(p.source))
        throw new InputError("provenance", line);
      return identify(p.id as string, p.cwd);
    }
    if (typeof r.type === "string" && ["session_meta", "event_msg", "response_item", "turn_context", "compacted"].includes(r.type)) {
      if (!object(r.payload) || !string(r.timestamp) || r.type === "session_meta" ||
        ((r.type === "event_msg" || r.type === "response_item") && !string(r.payload.type))) return issue("invalid");
      if (!root || source !== "codex") {
        const activity = isCodex && !(r.type === "event_msg" && r.payload.info === null);
        return issue(activity ? "unidentified" : "unknown");
      }
      return codex(r.type, r.payload, emit);
    }
    issue("unknown");
  });
  if (!source || !root || !active) throw new InputError(child ? "child" : !lines ? "empty" :
    !damaged && (metadata || source) ? "inactive" : "invalid");
  const session: Exclude<SourceSession, { source: "bob" }> = { source, root, cwd };
  return { source: session.source, session, lines };
}
