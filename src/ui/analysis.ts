import type { FullDiagnosis, ObserveReport, Session } from "../domain/types";
import { diagnoseWithCatalogs } from "../diagnose";
import { observe } from "../observe";
import { parseSession } from "../parser";
import { describeError, readSession } from "../transcripts";
import { fileReader, readFileText } from "./file-reader";
import type { PublicTranscript } from "../diagnose/transcript";


export type AnalysisSource = "demo" | "file";

export interface AnalyzedExport {
  fileName: string;
  source: AnalysisSource;
  report: ObserveReport;
  diagnosis: FullDiagnosis;
}

export type AnalysisErrorCode =
  | "empty-file"
  | "invalid-json"
  | "not-bob-export"
  | "analysis-failed";

export interface AnalysisError {
  fileName: string;
  code: AnalysisErrorCode;
  message: string;
}

export type AnalysisResult =
  | { ok: true; value: AnalyzedExport }
  | { ok: false; error: AnalysisError };

/**
 * Run the browser-safe analysis pipeline without retaining or exposing raw input.
 * Every failure becomes an actionable UI result; untrusted parser details are not
 * forwarded verbatim to the presentation layer.
 */
export function analyzeExport(
  raw: string,
  fileName: string,
  source: AnalysisSource,
  maxContextWindow: number | null = null
): AnalysisResult {
  if (raw.trim().length === 0) {
    return {
      ok: false,
      error: {
        fileName,
        code: "empty-file",
        message:
          "This file is empty. Select a JSON export generated from the Tasks area in IBM Bob.",
      },
    };
  }

  const parsed = parseSession(raw);
  if (!parsed.ok) {
    const invalidJson = parsed.error.message.startsWith("Invalid JSON:");
    return {
      ok: false,
      error: {
        fileName,
        code: invalidJson ? "invalid-json" : "not-bob-export",
        message: invalidJson
          ? "This content is not valid JSON. Export the session again and select the file without editing it."
          : "This JSON does not match the structure of an IBM Bob session export. In Bob, use Tasks → export JSON.",
      },
    };
  }

  return analyzeBob(parsed.value, fileName, source, maxContextWindow);
}

function analyzeBob(session: Session, fileName: string, source: AnalysisSource, maxContextWindow: number | null): AnalysisResult {
  try {
    const report = observe(session, maxContextWindow);
    const diagnosis = diagnoseWithCatalogs(report);
    return {
      ok: true,
      value: { fileName, source, report, diagnosis },
    };
  } catch {
    return {
      ok: false,
      error: {
        fileName,
        code: "analysis-failed",
        message:
          "The export was read, but the analysis could not be completed. Try exporting the session again.",
      },
    };
  }
}


export type TranscriptSummary = Omit<PublicTranscript, "calls" | "samples"> & { attempts: number };
const bobErrorLimit = 64 * 1024 * 1024;
type FileResult = AnalysisResult | { transcript: TranscriptSummary };

export async function analyzeFile(file: File, readText?: (file: File) => Promise<string>): Promise<FileResult> {
  try {
    const bytes = readText ? new TextEncoder().encode(await readText(file)) : null;
    const input = await readSession(bytes ? async function* () { yield bytes; } : fileReader(file));
    if (input.source === "bob") return analyzeBob(input.session, file.name, "file", null);
    const { calls, samples, ...summary } = input.report;
    return { transcript: { ...summary, attempts: calls.length } };
  } catch (error) {
    // Outside JSONL the user meant a Bob export: name the file and the cause.
    if (!/\.jsonl$/i.test(file.name) && file.size <= bobErrorLimit) {
      try {
        return analyzeExport(await (readText ?? readFileText)(file), file.name, "file");
      } catch { /* Unreadable: report it below. */ }
    }
    const { message, line } = describeError(error);
    return { ok: false, error: {
      fileName: "Local file", code: "analysis-failed",
      message: "The file could not be read. " + message + (line ? " Line " + line + "." : ""),
    } };
  }
}
