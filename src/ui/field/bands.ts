/**
 * Turns a session's context summary into the bands drawn by the needle field.
 * Pure and display-only: nothing here feeds the diagnosis.
 */
import type { ContextSummary, Finding } from "../../domain/types";

/** Slot ids are shared with the shader, which keeps one style per slot. */
export const SLOT = {
  tools: 0, idle: 1, prompts: 2, skills: 3, other: 4,
  talk: 5, added: 6, gone: 7, rules: 8, mcp: 9,
} as const;
export const SLOT_COUNT = 10;
export type Slot = (typeof SLOT)[keyof typeof SLOT];

export interface Band {
  slot: Slot;
  label: string;
  note: string;
  tokens: number;
  /** Tokens a finding points at. Drawn in the accent colour. */
  waste: boolean;
  estimate: boolean;
}

/** Above this, one needle stands for several tokens. */
export const MAX_NEEDLES = 20_000;

const finite = (value: number | undefined): number =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;

function impact(findings: readonly Finding[], kind: Finding["kind"]): number {
  return findings
    .filter((finding) => finding.kind === kind)
    .reduce((sum, finding) => sum + finite(finding.tokenImpact), 0);
}

/** Top to bottom: the conversation, then everything loaded before it. */
export function contextBands(
  context: ContextSummary,
  findings: readonly Finding[]
): Band[] {
  const b = context.breakdown;
  const tools = finite(b.toolDefinitions);
  const idle = Math.min(tools, impact(findings, "unused-tool"));
  const skills = finite(b.skills);
  const prompts = finite(b.toolSystemPrompts);
  const rules = finite(b.projectRules);
  const mcp = finite(b.mcpToolDefinitions);
  const named = tools + skills + prompts + rules + mcp;
  const bands: Band[] = [
    { slot: SLOT.talk, label: "Conversation", note: "Prompt, replies, calls and their output",
      tokens: finite(context.conversationTokens), waste: false, estimate: false },
    { slot: SLOT.rules, label: "Project rules", note: "What this repository tells the agent",
      tokens: rules, waste: false, estimate: false },
    { slot: SLOT.other, label: "Other prompt sections", note: "Static sections, base rules, instructions, environment, role",
      tokens: finite(context.fixedOverhead - named), waste: false, estimate: false },
    { slot: SLOT.mcp, label: "MCP tools", note: "Definitions added by MCP servers",
      tokens: mcp, waste: false, estimate: false },
    { slot: SLOT.skills, label: "Skills",
      note: impact(findings, "skill-overhead") > 0 ? "Measured, while none was declared" : "Loaded with the session",
      tokens: skills, waste: impact(findings, "skill-overhead") > 0, estimate: false },
    { slot: SLOT.prompts, label: "Tool prompts", note: "How to use each tool",
      tokens: prompts, waste: false, estimate: false },
    { slot: SLOT.idle, label: "Idle tools", note: "Never called in this session",
      tokens: idle, waste: true, estimate: true },
    { slot: SLOT.tools, label: idle > 0 ? "Other tool definitions" : "Tool definitions", note: "Sent on every turn",
      tokens: tools - idle, waste: false, estimate: idle > 0 },
  ];
  return bands.filter((band) => band.tokens > 0);
}

/** Adds up several tasks, slot by slot, in the order of a single one. */
export function mergeBands(lists: readonly (readonly Band[])[]): Band[] {
  const order: readonly Slot[] = [
    SLOT.talk, SLOT.rules, SLOT.other, SLOT.mcp, SLOT.skills, SLOT.prompts, SLOT.idle, SLOT.tools,
  ];
  return order.flatMap((slot) => {
    const same = lists.flat().filter((band) => band.slot === slot);
    return same.length === 0 ? [] : [{
      ...same[0], tokens: totalTokens(same), waste: same.some((band) => band.waste),
    }];
  });
}

export const totalTokens = (bands: readonly Band[]): number =>
  bands.reduce((sum, band) => sum + band.tokens, 0);

/** Whole tokens per needle, so that the larger round still fits. */
export const tokensPerNeedle = (tokens: number): number =>
  Math.max(1, Math.ceil(tokens / MAX_NEEDLES));

export type Count = readonly [slot: Slot, needles: number];

export const needleCounts = (bands: readonly Band[], unit: number): Count[] =>
  bands.map((band) => [band.slot, Math.max(1, Math.round(band.tokens / unit))] as const);

export const countNeedles = (counts: readonly Count[]): number =>
  counts.reduce((sum, [, n]) => sum + n, 0);

/**
 * For each needle of the first round, its place in the second. Needles stay in
 * their own band when they can, others fill what grew, and the rest are listed
 * after the second round as left behind.
 */
export function matchRounds(
  first: readonly Count[],
  second: readonly Count[]
): { place: Int32Array; left: number } {
  const totalB = countNeedles(second);
  const place = new Int32Array(Math.max(countNeedles(first), totalB)).fill(-1);
  const pools = new Map<Slot, number[]>();
  let index = 0;
  for (const [slot, n] of first) {
    pools.set(slot, Array.from({ length: n }, () => index++));
  }
  const holes: number[] = [];
  let offset = 0;
  for (const [slot, n] of second) {
    const kept = pools.get(slot)?.splice(0, n) ?? [];
    kept.forEach((needle, k) => { place[needle] = offset + k; });
    for (let k = kept.length; k < n; k++) holes.push(offset + k);
    offset += n;
  }
  const spare = [...pools.values()].flat();
  // A longer second round brings needles that the first one did not have.
  while (spare.length < holes.length) spare.push(index++);
  spare.forEach((needle, k) => {
    place[needle] = k < holes.length ? holes[k] : totalB + k - holes.length;
  });
  return { place, left: Math.max(0, spare.length - holes.length) };
}
