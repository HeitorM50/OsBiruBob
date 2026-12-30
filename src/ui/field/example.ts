/**
 * Figures of the built-in example, shown before any file is opened.
 * `bands.test.ts` checks them against the real pipeline.
 */
import { SLOT, type Count } from "./bands";

export const FIRST_RUN: readonly Count[] = [
  [SLOT.talk, 7145], [SLOT.other, 1025], [SLOT.skills, 1541],
  [SLOT.prompts, 2470], [SLOT.idle, 1175], [SLOT.tools, 4228],
];

export const SECOND_RUN: readonly Count[] = [
  [SLOT.talk, 5811], [SLOT.rules, 121], [SLOT.other, 934], [SLOT.skills, 826],
  [SLOT.prompts, 456], [SLOT.tools, 5403],
];

export const EXAMPLE_LABELS: Readonly<Record<number, string>> = {
  [SLOT.talk]: "Conversation",
  [SLOT.other]: "Other prompt sections",
  [SLOT.skills]: "Skills",
  [SLOT.prompts]: "Tool prompts",
  [SLOT.idle]: "Idle tools",
  [SLOT.tools]: "Other tool definitions",
};
