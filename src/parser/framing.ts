import type { Issue } from "../domain/types";

export const chunkSize = 64 * 1024;
export const lineLimit = 8 * 1024 * 1024;
export type Reader = () => AsyncIterable<Uint8Array>;
export class InputError extends Error {
  constructor(readonly code: "bom" | "mixed" | "identity" | "empty" | "invalid" |
    "inactive" | "child" | "fork" | "provenance" | "limit" | "unreadable" | "bobOnly",
    readonly line?: number) {
    super(code);
  }
}

// Only a single top-level object with Bob's four fields may be buffered.
// Track short top-level keys only. A second value ends the probe immediately.
export async function bobCandidate(read: Reader): Promise<string | null> {
  let depth = 0, quoted = false, escaped = false, done = false, key = false;
  let name = "", offset = 0;
  const fields = new Set<string>();
  for await (const chunk of read()) {
    for (const byte of chunk) {
      // A saved Bob export may start with a UTF-8 byte order mark.
      if (offset < 3 && byte === [239, 187, 191][offset]) { offset++; continue; }
      if (offset === 1 || offset === 2) return null;
      offset = 3;
      if (quoted) {
        if (key && name.length < 80) name += String.fromCharCode(byte);
        if (escaped) escaped = false;
        else if (byte === 92) escaped = true;
        else if (byte === 34) {
          quoted = false;
          if (key) {
            let field: unknown;
            if (name.length < 80) {
              try { field = JSON.parse(name); } catch { return null; }
            }
            if (field === "version" || field === "exportedAt" || field === "workspace" || field === "tasks") fields.add(field);
            key = false;
          }
        }
        continue;
      }
      if ([32, 9, 10, 13].includes(byte)) continue;
      if (done || (depth === 0 && byte !== 123)) return null;
      if (byte === 34) { quoted = true; name = '"'; }
      if (byte === 123 || byte === 91) { depth++; key = depth === 1; }
      if (byte === 44 && depth === 1) key = true;
      if (byte === 125 || byte === 93) {
        if (--depth === 0) {
          if (fields.size !== 4) return null;
          done = true;
        }
      }
    }
  }
  if (!done) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let raw = "";
  for await (const chunk of read()) raw += decoder.decode(chunk, { stream: true });
  return raw + decoder.decode();
}

export async function frame(read: Reader, consume: (line: number, value: unknown, issue?: Issue) => void) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let buffer = new Uint8Array(chunkSize);
  let size = 0, line = 0;
  function finish(tail: boolean) {
    line++;
    const length = size;
    size = 0;
    if (line === 1 && length >= 3 && buffer[0] === 239 && buffer[1] === 187 && buffer[2] === 191)
      throw new InputError("bom", line);
    if (length > lineLimit) return consume(line, null, "oversized");
    let text: string;
    try { text = decoder.decode(buffer.subarray(0, length)); }
    catch { return consume(line, null, "encoding"); }
    if (/^[\t\r ]*$/.test(text)) return consume(line, null, "blank");
    let value: unknown;
    try { value = JSON.parse(text); }
    catch { return consume(line, null, tail ? "truncated" : "malformed"); }
    consume(line, value);
  }
  for await (const chunk of read()) {
    let start = 0;
    while (start < chunk.length) {
      const lf = chunk.indexOf(10, start);
      const end = lf < 0 ? chunk.length : lf;
      const next = size + end - start;
      if (size <= lineLimit) {
        if (next > buffer.length) {
          const grown = new Uint8Array(Math.min(lineLimit, Math.max(next, buffer.length * 2)));
          grown.set(buffer);
          buffer = grown;
        }
        buffer.set(chunk.subarray(start, Math.min(end, start + lineLimit - size)), size);
        size = Math.min(lineLimit + 1, next);
      }
      if (lf < 0) break;
      finish(false);
      start = lf + 1;
    }
  }
  if (size) finish(true);
  return line;
}
