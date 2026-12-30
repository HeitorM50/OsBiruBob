import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import sampleExport from "../../fixtures/sample-export.json?raw";
import rodadaBExport from "../../benchmark/rodada-b.json?raw";
import { compare } from "../compare";
import {
  prescribeAgentsMd,
  prescribeCustomMode,
  prescribeMcpEnablement,
  prescribeOverheadReduction,
} from "../prescribe";
import {
  analyzeExport, analyzeFile, type TranscriptSummary,
  type AnalysisError,
  type AnalyzedExport,
} from "./analysis";
import { TranscriptScreen } from "./TranscriptScreen";
import "./theme.css";
import { DiagnoseScreen } from "./DiagnoseScreen";
import { PrescriptionScreen } from "./PrescriptionScreen";
import { ComparisonScreen } from "./ComparisonScreen";
import { FixPreview } from "./FixPreview";
import { Landing, scrollToLoad, type UploadMode } from "./Landing";
import { NeedleField } from "./field/NeedleField";
import type { FieldScene } from "./field/controller";
import { contextBands, mergeBands, type Band, type Slot } from "./field/bands";

const DEMO_MAX_CONTEXT_WINDOW = 270_000;

type Theme = "light" | "dark";
type Screen = "load" | "diagnose" | "fix" | "compare";

const STEPS: ReadonlyArray<{ id: Screen; label: string }> = [
  { id: "load", label: "Load" },
  { id: "diagnose", label: "Diagnose" },
  { id: "fix", label: "Fix" },
  { id: "compare", label: "Compare" },
];

function getInitialTheme(): Theme {
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

interface LoadedAnalysis extends AnalyzedExport {
  id: number;
}

interface InputError extends AnalysisError {
  id: number;
}

export interface AppProps {
  readText?: (file: File) => Promise<string>;
  exampleContent?: string;
  exampleContentB?: string;
}

function sessionBands(analysis: AnalyzedExport): Band[] {
  return mergeBands(analysis.report.tasks.flatMap((task) =>
    task.parentId === null && task.context !== null
      ? [contextBands(task.context, analysis.diagnosis.findings.filter((f) => f.taskId === task.taskId))]
      : []
  ));
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function defaultTaskIndex(analysis: LoadedAnalysis | undefined): number {
  if (!analysis) return 0;
  const roots = analysis.report.tasks.filter((task) => task.parentId === null);
  const firstWithContext = roots.findIndex((task) => task.context !== null);
  return firstWithContext >= 0 ? firstWithContext : 0;
}

export default function App({
  readText,
  exampleContent = sampleExport,
  exampleContentB = rodadaBExport,
}: AppProps): React.JSX.Element {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadModeRef = useRef<UploadMode>("replace");
  const nextId = useRef(1);
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [activeScreen, setActiveScreen] = useState<Screen>("load");
  const [focusedFindingId, setFocusedFindingId] = useState<string | null>(null);
  const [focusedPrescriptionId, setFocusedPrescriptionId] = useState<
    string | null
  >(null);
  const [maxContextWindowInput, setMaxContextWindowInput] = useState("");
  const [contextWindowAssumed, setContextWindowAssumed] = useState(false);
  const [selectedTaskIndex, setSelectedTaskIndex] = useState(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  function toggleTheme(): void {
    setTheme((current) => (current === "light" ? "dark" : "light"));
  }

  const [transcript, setTranscript] = useState<TranscriptSummary | null>(null);
  const errorRef = useRef<HTMLElement>(null);
  const [analyses, setAnalyses] = useState<LoadedAnalysis[]>([]);
  const [errors, setErrors] = useState<InputError[]>([]);
  const [loadingNames, setLoadingNames] = useState<string[]>([]);
  const [dragActive, setDragActive] = useState(false);

  // Each step is a separate page, not a section of one long document. Without
  // this, switching steps while scrolled down keeps the old offset and the new
  // screen opens on blank space or halfway through its content.
  // Replacing the file keeps the step but still opens a new page.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
    // Coming back to Load with something open: go to the files, not the opening.
    if (activeScreen === "load" && (transcript || analyses.length > 0)) scrollToLoad("auto");
  }, [activeScreen, transcript, analyses]);

  useEffect(() => {
    if (errors.length) errorRef.current?.focus();
  }, [errors]);

  const loading = loadingNames.length > 0;

  function withId(value: AnalyzedExport): LoadedAnalysis {
    return { ...value, id: nextId.current++ };
  }

  function errorWithId(error: AnalysisError): InputError {
    return { ...error, id: nextId.current++ };
  }

  async function loadFiles(
    files: readonly File[],
    mode: UploadMode = "replace"
  ): Promise<void> {
    if (files.length === 0 || loading) return;

    setDragActive(false);
    setErrors([]);
    setFocusedFindingId(null);
    setFocusedPrescriptionId(null);
    setLoadingNames(["local session data"]);
    const results = [];
    for (const file of files) {
      const result = await analyzeFile(file, readText);
      if ("transcript" in result) {
        if (files.length !== 1 || mode !== "replace") {
          setErrors([errorWithId({
            fileName: "JSONL", code: "analysis-failed",
            message: "Select one JSONL session with Select files. Use the CLI --folder option for multiple sessions. Comparison requires IBM Bob exports.",
          })]);
          setActiveScreen("load");
        } else {
          setAnalyses([]);
          setTranscript(result.transcript);
          setActiveScreen("diagnose");
        }
        setLoadingNames([]);
        return;
      }
      results.push(result);
    }

    const accepted = results
      .filter((result) => result.ok)
      .map((result) => withId(result.value));
    const rejected = results
      .filter((result) => !result.ok)
      .map((result) => errorWithId(result.error));

    setErrors(rejected);
    if (rejected.length > 0) {
      setActiveScreen("load");
    } else if (accepted.length > 0) {
      setTranscript(null);
      if (mode === "add-round-b") {
        setAnalyses((current) =>
          current.length > 0 ? [current[0], ...accepted] : accepted
        );
        setActiveScreen("compare");
      } else if (mode === "set-round-a") {
        setAnalyses((current) =>
          current.length > 1
            ? [accepted[0], ...current.slice(1)]
            : accepted
        );
        if (contextWindowAssumed) {
          setMaxContextWindowInput("");
          setContextWindowAssumed(false);
        }
        setSelectedTaskIndex(defaultTaskIndex(accepted[0]));
        setActiveScreen("diagnose");
      } else {
        setAnalyses(accepted);
        if (contextWindowAssumed) {
          setMaxContextWindowInput("");
          setContextWindowAssumed(false);
        }
        setSelectedTaskIndex(defaultTaskIndex(accepted[0]));
        setActiveScreen("diagnose");
      }
    }
    setLoadingNames([]);
  }

  async function loadExample(): Promise<void> {
    if (loading) return;

    nextId.current = 1;
    setAnalyses([]);
    setErrors([]);
    setFocusedFindingId(null);
    setFocusedPrescriptionId(null);
    setLoadingNames(["sample-export.json", "rodada-b.json"]);
    await nextFrame();

    const resultA = analyzeExport(
      exampleContent,
      "sample-export.json",
      "demo",
      DEMO_MAX_CONTEXT_WINDOW
    );
    const resultB = analyzeExport(
      exampleContentB,
      "rodada-b.json",
      "demo",
      DEMO_MAX_CONTEXT_WINDOW
    );

    const newAnalyses = [];
    const newErrors = [];
    if (resultA.ok) newAnalyses.push(withId(resultA.value));
    else newErrors.push(errorWithId(resultA.error));

    if (resultB.ok) newAnalyses.push(withId(resultB.value));
    else newErrors.push(errorWithId(resultB.error));

    if (newErrors.length > 0) {
      setErrors(newErrors);
      setActiveScreen("load");
    } else if (newAnalyses.length > 0) {
      setTranscript(null);
      setAnalyses(newAnalyses);
      setMaxContextWindowInput(String(DEMO_MAX_CONTEXT_WINDOW));
      setContextWindowAssumed(true);
      setSelectedTaskIndex(defaultTaskIndex(newAnalyses[0]));
      setActiveScreen("diagnose");
    }
    setLoadingNames([]);
  }

  function clearAnalyses(): void {
    setTranscript(null);
    nextId.current = 1;
    setAnalyses([]);
    setErrors([]);
    setLoadingNames([]);
    setDragActive(false);
    setFocusedFindingId(null);
    setFocusedPrescriptionId(null);
    setMaxContextWindowInput("");
    setContextWindowAssumed(false);
    setSelectedTaskIndex(0);
    setActiveScreen("load");
    if (inputRef.current) inputRef.current.value = "";
  }

  function pick(mode: UploadMode): void {
    uploadModeRef.current = mode;
    inputRef.current?.click();
  }

  function navigateToPrescription(prescriptionId: string): void {
    setFocusedFindingId(null);
    setFocusedPrescriptionId(prescriptionId);
    setActiveScreen("fix");
  }

  const selectedAnalysis = analyses[0];

  const rootTasks = useMemo(
    () =>
      selectedAnalysis?.report.tasks.filter((task) => task.parentId === null) ??
      [],
    [selectedAnalysis]
  );

  const safeTaskIndex =
    selectedTaskIndex >= 0 && selectedTaskIndex < rootTasks.length
      ? selectedTaskIndex
      : 0;
  const selectedTask = rootTasks[safeTaskIndex] ?? null;

  function navigateToFinding(findingId: string): void {
    setFocusedPrescriptionId(null);
    if (selectedAnalysis && rootTasks.length > 1) {
      const finding = selectedAnalysis.diagnosis.findings.find(
        (f) => f.id === findingId
      );
      if (finding) {
        const ownerIndex = rootTasks.findIndex(
          (t) => t.taskId === finding.taskId
        );
        if (ownerIndex >= 0) setSelectedTaskIndex(ownerIndex);
      }
    }
    setFocusedFindingId(findingId);
    setActiveScreen("diagnose");
  }

  const prescriptions = useMemo(() => {
    if (!selectedAnalysis) return [];
    const rootTaskIds = selectedAnalysis.report.tasks
      .filter((task) => task.parentId === null)
      .map((task) => task.taskId);
    const { findings } = selectedAnalysis.diagnosis;
    return [
      ...prescribeAgentsMd(findings, { rootTaskIds }),
      ...prescribeCustomMode(findings),
      ...prescribeOverheadReduction(findings),
      ...prescribeMcpEnablement(findings),
    ];
  }, [selectedAnalysis]);

  const diagnoseFindings = selectedAnalysis?.diagnosis.findings.filter(
    (finding) => finding.taskId === selectedTask?.taskId
  ) ?? [];
  const blockers = selectedAnalysis?.diagnosis.blockers ?? [];

  const comparison = useMemo(
    () =>
      analyses[0] !== undefined && analyses[1] !== undefined
        ? compare(analyses[0].report, analyses[1].report)
        : null,
    [analyses]
  );

  const bands = useMemo(
    () => selectedTask?.context
      ? contextBands(
          selectedTask.context,
          selectedAnalysis.diagnosis.findings.filter((f) => f.taskId === selectedTask.taskId)
        )
      : [],
    [selectedTask, selectedAnalysis]
  );
  const mcpCost = useMemo(() => {
    const ids = new Set(
      selectedAnalysis?.diagnosis.findings.filter((f) => f.taskId === selectedTask?.taskId).map((f) => f.id)
    );
    return prescriptions
      .filter((p) => p.kind === "enable-mcp" && p.findingIds.some((id) => ids.has(id)))
      .reduce((sum, p) => sum + (p.estimatedTokenCost ?? 0), 0);
  }, [prescriptions, selectedAnalysis, selectedTask]);

  const [highlight, setHighlight] = useState<Slot | null>(null);
  const [tried, setTried] = useState<readonly Slot[]>([]);
  useEffect(() => { setTried([]); }, [selectedTask]);
  useEffect(() => { setHighlight(null); }, [activeScreen, selectedTask]);

  const scene = useMemo<FieldScene>(() => {
    if (activeScreen === "load" || (!selectedAnalysis && !transcript)) {
      return { kind: "landing", dragging: dragActive };
    }
    if (transcript) {
      return {
        kind: "lines", lines: transcript.lines,
        marked: transcript.findings.flatMap((f) => f.positions.map((p) => p.line)),
      };
    }
    if (activeScreen === "compare" && analyses[1]) {
      const [first, second] = [sessionBands(analyses[0]), sessionBands(analyses[1])];
      if (first.length > 0 && second.length > 0) return { kind: "rounds", first, second };
      return { kind: "idle" };
    }
    if (bands.length === 0) return { kind: "idle" };
    return {
      kind: "bands", bands, added: mcpCost,
      hover: activeScreen === "diagnose" ? highlight : null,
      cuts: activeScreen === "fix" ? tried : [],
    };
  }, [activeScreen, analyses, bands, dragActive, highlight, mcpCost, selectedAnalysis, transcript, tried]);

  const landing = scene.kind === "landing";
  const hasData = transcript !== null || selectedAnalysis !== undefined;

  function goTo(screen: Screen): void {
    if (screen === "load" && activeScreen === "load") { scrollToLoad("smooth"); return; }
    setFocusedFindingId(null);
    setFocusedPrescriptionId(null);
    setActiveScreen(screen);
  }

  return (
    <div className={landing ? "app landing" : "app tool"} data-has-data={hasData || undefined}>
      <a className="skip" href="#main">Skip to content</a>
      <NeedleField scene={scene} />

      <header data-field-header>
        <button
          type="button"
          className="brand"
          onClick={() => (landing ? window.scrollTo({ top: 0, behavior: "smooth" }) : goTo("load"))}
        >
          Hindsight
        </button>
        <span className="file">
          {transcript ? "Local JSONL" : analyses[0]?.fileName ?? "no file"}
        </span>
        <nav aria-label="Analysis steps">
          {STEPS.map((step) => (
            <button
              key={step.id}
              type="button"
              disabled={!(step.id === "load" || selectedAnalysis !== undefined || (step.id === "diagnose" && !!transcript))}
              aria-current={activeScreen === step.id ? "step" : undefined}
              onClick={() => goTo(step.id)}
            >
              {step.label}
            </button>
          ))}
        </nav>
        <button type="button" className="theme" onClick={toggleTheme}>
          {theme === "light" ? "Dark theme" : "Light theme"}
        </button>
      </header>

      <input
        ref={inputRef}
        id={inputId}
        hidden
        type="file"
        accept=".json,.jsonl,application/json,application/x-ndjson"
        multiple
        aria-label="Select IBM Bob JSON exports or one Claude Code or Codex JSONL session"
        onChange={(event) => {
          const mode = uploadModeRef.current;
          uploadModeRef.current = "replace";
          void loadFiles(Array.from(event.currentTarget.files ?? []), mode);
          event.currentTarget.value = "";
        }}
      />

      {landing ? (
        <Landing
          loading={loading}
          loadingNames={loadingNames}
          errors={errors}
          errorRef={errorRef}
          analyses={analyses}
          hasTranscript={transcript !== null}
          onExample={() => void loadExample()}
          onPick={pick}
          onFiles={(files) => void loadFiles(files)}
          onDragging={setDragActive}
          onReturn={() => setActiveScreen("diagnose")}
          onClear={clearAnalyses}
        />
      ) : (
        <div className="panel" id="main" key={activeScreen}>
          {loading && <p className="busy" role="status">Analyzing local session data…</p>}
          {transcript ? (
            <TranscriptScreen report={transcript} replace={() => pick("replace")} />
          ) : activeScreen === "diagnose" ? (
            <DiagnoseScreen
              context={selectedTask?.context ?? null}
              bands={bands}
              onHighlightBand={setHighlight}
              onContinue={() => goTo("fix")}
              findings={diagnoseFindings}
              blockers={blockers.filter((item) => item.taskId === selectedTask?.taskId)}
              prescriptions={prescriptions}
              onNavigateToPrescription={navigateToPrescription}
              focusedFindingId={focusedFindingId}
              tasks={rootTasks}
              selectedTaskIndex={safeTaskIndex}
              onSelectTaskIndex={setSelectedTaskIndex}
              maxContextWindowInput={maxContextWindowInput}
              onMaxContextWindowChange={(value) => {
                setMaxContextWindowInput(value);
                setContextWindowAssumed(false);
              }}
              contextWindowAssumed={contextWindowAssumed}
            />
          ) : activeScreen === "fix" ? (
            <main>
              <PrescriptionScreen
                prescriptions={prescriptions}
                findings={selectedAnalysis.diagnosis.findings}
                blockers={blockers}
                rootTaskIds={rootTasks.map((task) => task.taskId)}
                existingAgentsMd={null}
                onNavigateToFinding={navigateToFinding}
                focusedPrescriptionId={focusedPrescriptionId}
                preview={bands.length > 0 && (
                  <FixPreview bands={bands} mcpCost={mcpCost} active={tried} onChange={setTried} />
                )}
                onContinue={() => goTo("compare")}
              />
            </main>
          ) : (
            <ComparisonScreen
              comparison={comparison}
              roundA={selectedAnalysis.report}
              onAddRoundB={() => pick("add-round-b")}
              onViewPrescriptions={() => goTo("fix")}
            />
          )}
        </div>
      )}
    </div>
  );
}
