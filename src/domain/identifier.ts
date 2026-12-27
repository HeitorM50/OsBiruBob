/** Identifier-like values only: binaries, tool names, catalogue groups. */
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/;

export function identifier(value: unknown): string | null {
  return typeof value === "string" && IDENTIFIER.test(value) ? value : null;
}

export function displayToolName(name: string): string {
  return identifier(name) ?? "[REDACTED]";
}
