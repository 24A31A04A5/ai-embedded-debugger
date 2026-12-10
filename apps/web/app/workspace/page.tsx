"use client";

// Force dynamic rendering - this page fetches live data from API and uses Clerk auth
export const dynamic = "force-dynamic";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ImperativePanelHandle } from "react-resizable-panels";
import { AlertCircle, CheckCircle2, FolderOpen, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import {
  useApiClient,
  type ProjectFileMetadata,
  type DebugSessionSummary,
  type FeedbackResponse,
  type BoardType,
} from "@/lib/api-client";
import {
  WorkspaceHeader,
  ProjectFilesPanel,
  CodeWorkspace,
  DiagnosticTabs,
  CodeDiffPreview,
  WorkspaceFooter,
  type Project,
  type DiagnosticTab,
} from "@/components/workspace";
import type { SerialConnectionState } from "@/lib/serial-service";
import { WebSerialConnection } from "@/lib/serial-service";
import type { SerialLogSource } from "@/components/serial/SerialMonitor";
import {
  PremiumNav,
  type WorkspaceNavTarget,
} from "@/components/navigation/PremiumNav";
import { CreateProjectDialog } from "@/components/workspace/CreateProjectDialog";
import { AIAnalysisPanel, type DiagnosisResult } from "@/components/ai";
import { VoiceModeDialog } from "@/components/ai/VoiceModeDialog";
import { useCodeHistory } from "@/components/ai/diff-types";
import { computeSimpleHash } from "@/lib/hash-utils";
import { generateUnifiedDiff, formatUnifiedDiff } from "@/lib/diff-utils";
import { getProjectFileType } from "@/lib/project-files";

/* ────────────────────────────────────────────────────────────
   Toast Notification
   ──────────────────────────────────────────────────────────── */

type ToastType = "success" | "error";

function Toast({
  message,
  type,
  onClose,
}: {
  message: string;
  type: ToastType;
  onClose: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onClose, 4000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div
      className={`fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 z-50 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur-xl sm:max-w-md animate-in slide-in-from-bottom-4 ${
        type === "success"
          ? "border-success/40 bg-popover/90 text-success"
          : "border-destructive/40 bg-popover/90 text-destructive"
      }`}
    >
      {type === "success" ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
      ) : (
        <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
      )}
      <span className="min-w-0 flex-1 truncate text-xs sm:text-sm font-medium text-foreground">
        {message}
      </span>
      <button
        onClick={onClose}
        className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-white/5"
        aria-label="Close notification"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
   Workspace Page Root
   ──────────────────────────────────────────────────────────── */

export default function WorkspacePage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isDiagnosticsCollapsed, setIsDiagnosticsCollapsed] = useState(false);
  const [isWideLayout, setIsWideLayout] = useState(false);
  const [activeNavTarget, setActiveNavTarget] =
    useState<WorkspaceNavTarget>("workspace");
  const [diagnosticTab, setDiagnosticTab] =
    useState<DiagnosticTab>("compiler");
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [createProjectDialogOpen, setCreateProjectDialogOpen] = useState(false);

  // Active Project Content State
  const [compilerOutput, setCompilerOutput] = useState("");
  const [serialLogs, setSerialLogs] = useState("");
  const [serialLogSources, setSerialLogSources] = useState<SerialLogSource[]>([]);
  const [includeSerialLogsInAnalysis, setIncludeSerialLogsInAnalysis] =
    useState(false);
  const [activeFileName, setActiveFileName] = useState<string | undefined>(undefined);

  // AI & Session State
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState<DiagnosisResult | null>(null);
  // Track the firmware code that was analyzed at diagnosis creation time (for stale detection)
  const [firmwareCodeAnalyzed, setFirmwareCodeAnalyzed] = useState<string>("");
  const [sessions, setSessions] = useState<DebugSessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackResponse | null>(null);

  // Board Selection State
  const [selectedBoard, setSelectedBoard] = useState<BoardType | undefined>(undefined);

  // Serial Connection State for Footer
  // Uses real Web Serial state from WebSerialConnection singleton
  const [serialConnectionState, setSerialConnectionState] = useState<SerialConnectionState>(() =>
    WebSerialConnection.getInstance().getState()
  );

  // Wire up serial connection state changes
  useEffect(() => {
    const connection = WebSerialConnection.getInstance();
    const unsubscribe = connection.onStateChange((state) => {
      setSerialConnectionState(state);
    });
    return unsubscribe;
  }, []);

  // Files State
  const [files, setFiles] = useState<ProjectFileMetadata[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileListRequestIdRef = useRef(0);
  const isAnalyzingRef = useRef(false);

  // Diff Preview State (for AI suggested fixes)
  const [showDiffPreview, setShowDiffPreview] = useState(false);
  // Track when user has explicitly closed the preview (prevents auto-reopen)
  const [userDismissedDiff, setUserDismissedDiff] = useState(false);
  // Track the source filename for the current diff suggestion (detects staleness)
  const [diffSourceFileName, setDiffSourceFileName] = useState<string | null>(null);
  const originalCodeRef = useRef("");
  const applyFixActionRef = useRef<(() => void) | null>(null);
  const pendingApplyRef = useRef(false);
  const [hasGuardedApplyAction, setHasGuardedApplyAction] = useState(false);
  const diagnosticsPanelRef = useRef<ImperativePanelHandle | null>(null);

  // Toast
  const [toast, setToast] = useState<{ message: string; type: ToastType } | null>(null);
  const showToast = useCallback(
    (message: string, type: ToastType) => setToast({ message, type }),
    []
  );

  const api = useApiClient();

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    const updateLayout = () => setIsWideLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, []);

  useEffect(() => {
    const panel = diagnosticsPanelRef.current;
    if (!panel) return;
    if (isDiagnosticsCollapsed) {
      panel.collapse();
    } else {
      panel.expand();
    }
  }, [diagnosticsPanelRef, isDiagnosticsCollapsed]);

  // Per-file code history using useCodeHistory hook
  // Always call the hook, but only use it when activeFileName is set
  const defaultHistory = useCodeHistory({
    initialCode: "",
    filename: activeFileName || "default.c",
    maxHistorySize: 50,
  });

  // Use history when we have a filename, otherwise use empty default
  const firmwareHistory = activeFileName ? defaultHistory : null;
  const setEditorCode = defaultHistory.setCode;

  // Current firmware code from history
  const firmwareCode = firmwareHistory?.currentCode ?? "";

  // Load projects on initial mount
  useEffect(() => {
    async function loadProjects() {
      try {
        const data = await api.getProjects();
        if (data.length > 0) {
          data[0].active = true;
        }
        setProjects(data);
      } catch (e) {
        console.error("Failed to load projects", e);
      } finally {
        setLoading(false);
      }
    }
    loadProjects();
  }, [api]);

  const activeProject = projects.find((p) => p.active);

  const handleWorkspaceNavigate = useCallback(
    (target: WorkspaceNavTarget) => {
      if (target === "history") {
        setActiveNavTarget(target);
        setMobileSidebarOpen(true);
        return;
      }

      if (!activeProject) {
        if (target === "workspace") {
          setCreateProjectDialogOpen(true);
        } else {
          showToast("Select or create a project first.", "error");
        }
        return;
      }

      setActiveNavTarget(target);
      if (target === "compiler" || target === "serial") {
        setDiagnosticTab(target === "compiler" ? "compiler" : "monitor");
        setIsDiagnosticsCollapsed(false);
        return;
      }

      requestAnimationFrame(() => {
        document
          .querySelector<HTMLTextAreaElement>(
            "#workspace-code-editor textarea.inputarea"
          )
          ?.focus({ preventScroll: true });
      });
    },
    [activeProject, showToast]
  );

  const handleDiagnosticTabChange = useCallback((tab: DiagnosticTab) => {
    setDiagnosticTab(tab);
    setActiveNavTarget(tab === "compiler" ? "compiler" : "serial");
  }, []);

  // Load files and sessions when active project changes
  useEffect(() => {
    if (!activeProject) {
      setFiles([]);
      setSessions([]);
      setSelectedFileId(null);
      setActiveSessionId(null);
      setDiagnosis(null);
      setAnalysisError(null);
      setFeedback(null);
      setShowDiffPreview(false);
      setUserDismissedDiff(false);
      setDiffSourceFileName(null);
      return;
    }

    let cancelled = false;
    const fileRequestId = ++fileListRequestIdRef.current;
    async function loadProjectData() {
      try {
        const [filesData, sessionsData] = await Promise.all([
          api.listFiles(activeProject!.id),
          api.listSessions(activeProject!.id),
        ]);
        if (!cancelled) {
          if (fileListRequestIdRef.current === fileRequestId) {
            setFiles(filesData);
          }
          setSessions(sessionsData);
        }
      } catch (e) {
        console.error("Failed to load project data", e);
      }
    }
    loadProjectData();
    return () => {
      cancelled = true;
      fileListRequestIdRef.current += 1;
    };
  }, [activeProject, api]);

  // Project Actions
  const handleCreateProject = async (name: string, description?: string) => {
    const newProject = await api.createProject(name, description);
    setProjects((currentProjects) => [
      { ...newProject, active: true },
      ...currentProjects.map((project) => ({ ...project, active: false })),
    ]);
    setActiveNavTarget("workspace");
    showToast(`Created ${newProject.name}`, "success");
  };

  const handleSelectProject = (id: string) => {
    setProjects(projects.map((p) => ({ ...p, active: p.id === id })));
    setActiveNavTarget("workspace");
  };

  // Upload handler
  const handleUpload = useCallback(
    async (file: File) => {
      const fileType = getProjectFileType(file.name);
      if (!fileType) {
        showToast(
          "Unsupported file type. Choose .c, .h, .cpp, .ino, .py, or .log files.",
          "error"
        );
        return;
      }
      if (!activeProject) {
        showToast("Select or create a project before uploading.", "error");
        return;
      }

      setIsUploading(true);
      try {
        let content: string;
        try {
          content = await file.text();
        } catch (error) {
          const reason =
            error instanceof Error ? ` ${error.message}` : "";
          throw new Error(`Could not read ${file.name}.${reason}`);
        }

        const uploaded = await api.uploadFile(activeProject.id, file);
        fileListRequestIdRef.current += 1;
        setFiles((prev) => [
          uploaded,
          ...prev.filter((existing) => existing.id !== uploaded.id),
        ]);

        if (uploaded.file_type === "code") {
          const hasUnsavedChanges =
            Boolean(activeFileName) &&
            firmwareCode !== originalCodeRef.current;
          if (
            hasUnsavedChanges &&
            !window.confirm(
              `Open ${uploaded.filename}? Unsaved changes in ${activeFileName} will be lost.`
            )
          ) {
            showToast(
              `Uploaded ${uploaded.filename}; kept your unsaved editor contents.`,
              "success"
            );
            return;
          }

          setSelectedFileId(uploaded.id);
          setActiveFileName(uploaded.filename);
          setEditorCode(content, "manual_edit", { isAIFix: false });
          originalCodeRef.current = content;
          setActiveNavTarget("editor");
        } else {
          setSelectedFileId(uploaded.id);
          const looksLikeCompiler =
            /error:|warning:|undefined reference|linker|gcc|g\+\+/i.test(
              content.slice(0, 500)
            );
          if (looksLikeCompiler) {
            setCompilerOutput(content);
            setDiagnosticTab("compiler");
            setActiveNavTarget("compiler");
          } else {
            setSerialLogs(content);
            setSerialLogSources(content ? ["imported"] : []);
            setDiagnosticTab("serial");
            setActiveNavTarget("serial");
          }
        }

        showToast(`Uploaded and opened ${uploaded.filename}`, "success");
      } catch (e) {
        console.error("Upload failed", e);
        const msg =
          e instanceof Error
            ? e.message
            : "Upload failed. Please try again.";
        showToast(msg, "error");
      } finally {
        setIsUploading(false);
      }
    },
    [
      activeProject,
      activeFileName,
      api,
      firmwareCode,
      setEditorCode,
      showToast,
    ]
  );

  // Select file → populate editor or logs
  const handleSelectFile = useCallback(
    async (fileId: string) => {
      if (!activeProject) return false;
      if (fileId === selectedFileId) return true;

      try {
        const result = await api.getFileContent(activeProject.id, fileId);
        const { metadata, content } = result;

        if (metadata.file_type === "code") {
          const hasUnsavedChanges =
            Boolean(activeFileName) &&
            firmwareCode !== originalCodeRef.current;
          if (
            hasUnsavedChanges &&
            !window.confirm(
              `Open ${metadata.filename}? Unsaved changes in ${activeFileName} will be lost.`
            )
          ) {
            return false;
          }

          setSelectedFileId(fileId);
          setActiveFileName(metadata.filename);
          setEditorCode(content, "manual_edit", { isAIFix: false });
          originalCodeRef.current = content;
          setActiveNavTarget("editor");
        } else {
          setSelectedFileId(fileId);
          const looksLikeCompiler =
            /error:|warning:|undefined reference|linker|gcc|g\+\+/i.test(
              content.slice(0, 500)
            );
          if (looksLikeCompiler) {
            setCompilerOutput(content);
            setDiagnosticTab("compiler");
            setActiveNavTarget("compiler");
          } else {
            setSerialLogs(content);
            setSerialLogSources(content ? ["imported"] : []);
            setDiagnosticTab("serial");
            setActiveNavTarget("serial");
          }
        }
        return true;
      } catch (e) {
        console.error("Failed to load file content", e);
        const msg =
          e instanceof Error ? e.message : "Failed to load file content.";
        showToast(msg, "error");
        return false;
      }
    },
    [
      activeProject,
      activeFileName,
      api,
      firmwareCode,
      selectedFileId,
      setEditorCode,
      showToast,
    ]
  );

  // Delete file
  const handleDeleteFile = useCallback(
    async (fileId: string) => {
      if (!activeProject) return;
      try {
        await api.deleteFile(activeProject.id, fileId);
        setFiles((prev) => prev.filter((f) => f.id !== fileId));
        if (selectedFileId === fileId) setSelectedFileId(null);
        showToast("File deleted", "success");
      } catch (e) {
        console.error("Failed to delete file", e);
        showToast("Failed to delete file", "error");
      }
    },
    [activeProject, api, selectedFileId, showToast]
  );

  // AI Diagnostic Analysis
  const analysisSerialLogs = includeSerialLogsInAnalysis ? serialLogs : "";

  const handleAnalyze = async () => {
    if (isAnalyzingRef.current) return;
    if (!activeProject) {
      setAnalysisError("Select or create a project before analyzing.");
      return;
    }
    if (!firmwareCode.trim() && !compilerOutput.trim() && !analysisSerialLogs.trim()) {
      setAnalysisError("Open a source file or add compiler output or serial logs.");
      return;
    }

    isAnalyzingRef.current = true;
    setIsAnalyzing(true);
    setAnalysisError(null);
    setDiagnosis(null);
    // Reset the analyzed code reference before new analysis
    setFirmwareCodeAnalyzed("");
    setFeedback(null);
    setActiveSessionId(null);
    // Reset diff preview state on new analysis
    setShowDiffPreview(false);
    setUserDismissedDiff(false);
    setDiffSourceFileName(null);

    try {
      const session = await api.createSession(
        activeProject.id,
        firmwareCode,
        compilerOutput,
        analysisSerialLogs,
        undefined,
        {
          selectedFileIds: [],
          selectedDocumentIds: [],
          boardType: selectedBoard,
        }
      );

      setSessions((prev) => [
        {
          id: session.id,
          project_id: session.project_id,
          title: session.title,
          created_at: session.created_at,
          updated_at: session.updated_at,
        },
        ...prev,
      ]);
      setActiveSessionId(session.id);

      const aiMsg = session.messages.find((m) => m.role === "assistant");
      if (!aiMsg) {
        throw new Error("The API returned no diagnosis. Please retry the analysis.");
      }
      let parsedDiagnosis: DiagnosisResult;
      try {
        parsedDiagnosis = JSON.parse(aiMsg.content) as DiagnosisResult;
      } catch {
        throw new Error("The API returned an unreadable diagnosis. Please retry.");
      }
      // Capture the firmware code that was analyzed at this moment (for stale detection)
      setFirmwareCodeAnalyzed(firmwareCode);
      setDiagnosis(parsedDiagnosis);
    } catch (e) {
      console.error(e);
      const msg = e instanceof Error ? e.message : "Analysis failed. Please try again.";
      setAnalysisError(msg);
      showToast(msg, "error");
    } finally {
      isAnalyzingRef.current = false;
      setIsAnalyzing(false);
    }
  };

  // Select Historical Session
  const handleSelectSession = useCallback(
    async (sessionId: string) => {
      if (!activeProject) return;
      setActiveSessionId(sessionId);
      setActiveNavTarget("editor");
      setDiagnosis(null);
      setAnalysisError(null);
      setFirmwareCodeAnalyzed("");
      setFeedback(null);
      // Reset diff preview state on session change
      setShowDiffPreview(false);
      setUserDismissedDiff(false);
      setDiffSourceFileName(null);

      try {
        const [sessionData, feedbackData] = await Promise.all([
          api.getSession(activeProject.id, sessionId),
          api.getFeedback(sessionId).catch(() => null),
        ]);

        const userMsg = sessionData.messages.find((m) => m.role === "user");
        // Declare loadedCode at function scope so it can be used for firmwareCodeAnalyzed
        let loadedCode = "";
        if (userMsg) {
          const content = userMsg.content;
          const getSection = (marker: string) => {
            const start = content.indexOf(`[${marker}]`);
            if (start === -1) return "";
            const textStart = start + `[${marker}]\n`.length;
            const nextBracket = content.indexOf("\n\n[", textStart);
            return nextBracket === -1
              ? content.slice(textStart)
              : content.slice(textStart, nextBracket);
          };
          // Reset activeFileName to trigger new history
          setActiveFileName("main.c");
          // Load code into history when selecting from saved session
          loadedCode = getSection("firmware_code");
          const loadedCompilerOutput = getSection("compiler_output");
          const loadedSerialLogs = getSection("serial_logs");
          setCompilerOutput(loadedCompilerOutput);
          setSerialLogs(loadedSerialLogs);
          setSerialLogSources(loadedSerialLogs ? ["imported"] : []);
          if (loadedCompilerOutput) {
            setDiagnosticTab("compiler");
            setActiveNavTarget("compiler");
          } else if (loadedSerialLogs) {
            setDiagnosticTab("serial");
            setActiveNavTarget("serial");
          }
          originalCodeRef.current = loadedCode;
          // Use a ref to track that we're loading from session
          if (firmwareHistory) {
            firmwareHistory.setCode(loadedCode, "manual_edit", { isAIFix: false });
          }
        }

        const aiMsg = sessionData.messages.find((m) => m.role === "assistant");
        if (aiMsg) {
          setFirmwareCodeAnalyzed(loadedCode);
          setDiagnosis(JSON.parse(aiMsg.content));
        }

        setFeedback(feedbackData);
      } catch (e) {
        console.error("Failed to load session", e);
        showToast("Failed to load session", "error");
      }
    },
    [activeProject, api, showToast, firmwareHistory, setDiffSourceFileName]
  );

  // Delete Session
  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      if (!activeProject) return;
      try {
        await api.deleteSession(activeProject.id, sessionId);
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
        if (activeSessionId === sessionId) {
          setActiveSessionId(null);
          setDiagnosis(null);
          setFeedback(null);
        }
        showToast("Session deleted", "success");
      } catch (e) {
        console.error("Failed to delete session", e);
        showToast("Failed to delete session", "error");
      }
    },
    [activeProject, api, activeSessionId, showToast]
  );

  // Submit Feedback
  const handleSubmitFeedback = useCallback(
    async (rating: number) => {
      if (!activeSessionId) return;
      try {
        const res = await api.submitFeedback(activeSessionId, rating);
        setFeedback(res);
        showToast("Feedback recorded", "success");
      } catch (e) {
        console.error("Failed to submit feedback", e);
        showToast("Failed to submit feedback", "error");
      }
    },
    [activeSessionId, api, showToast]
  );

  const hasAnalysisInput = Boolean(
    firmwareCode.trim() || compilerOutput.trim() || analysisSerialLogs.trim()
  );
  const canAnalyze = Boolean(activeProject && hasAnalysisInput);
  const analyzeDisabledReason = !activeProject
    ? "Select or create a project before analyzing."
    : !hasAnalysisInput
      ? "Open a source file or add compiler output or serial logs."
      : undefined;

  // Helper: Check if diagnosis has fix suggestions
  const hasSuggestion = useMemo(() => {
    if (!diagnosis) return false;
    return Boolean(
      diagnosis.corrected_code?.trim() ||
      diagnosis.proposed_fix?.trim() ||
      diagnosis.compiler_messages?.some(
        (msg) => msg.suggested_fix && msg.suggested_fix.trim()
      )
    );
  }, [diagnosis]);

  // Helper: Map filename to Monaco language
  const getLanguageFromFilename = (filename?: string): string => {
    if (!filename) return "c";
    const lowerName = filename.toLowerCase();
    if (
      [".cpp", ".hpp", ".cc", ".cxx", ".ino"].some((extension) =>
        lowerName.endsWith(extension)
      )
    ) {
      return "cpp";
    }
    if (lowerName.endsWith(".c") || lowerName.endsWith(".h")) {
      return "c";
    }
    if (lowerName.endsWith(".py")) return "python";
    if (lowerName.endsWith(".sh") || lowerName.endsWith(".bash")) return "bash";
    if (lowerName.endsWith(".ts") || lowerName.endsWith(".tsx")) return "typescript";
    if (lowerName.endsWith(".js") || lowerName.endsWith(".jsx")) return "javascript";
    if (lowerName.endsWith(".rs")) return "rust";
    if (lowerName.endsWith(".go")) return "go";
    if (lowerName.endsWith(".json")) return "json";
    if (lowerName.endsWith(".md")) return "markdown";
    return "c";
  };

  // Helper: Extract diff preview data from diagnosis
  type DiffData = {
    originalCode: string;
    suggestedCode: string;
    language: string;
    isFullFileReplacement: boolean; // true = corrected_code, false = proposed_fix or compiler message fix
  } | null;

  // Get source filename for diff data - uses tracked file if available, falls back to activeFileName
  const diffSourceFileNameForData = diffSourceFileName ?? activeFileName;

  const diffData = useMemo<DiffData>(() => {
    if (!diagnosis) return null;

    let suggestedCode: string | null = null;
    let originalCode: string = "";
    let isFullFileReplacement = false;

    // Priority 1: corrected_code (full replacement)
    if (diagnosis.corrected_code?.trim()) {
      suggestedCode = diagnosis.corrected_code.trim();
      // Use the actual firmware code that was analyzed, not problem_observed text
      originalCode = firmwareCodeAnalyzed;
      isFullFileReplacement = true;
    }
    // Priority 2: proposed_fix (may be snippet or description)
    else if (diagnosis.proposed_fix?.trim()) {
      suggestedCode = diagnosis.proposed_fix.trim();
      // Use the actual firmware code that was analyzed, not problem_observed text
      originalCode = firmwareCodeAnalyzed;
      isFullFileReplacement = false;
    }
    // Priority 3: First compiler message with suggested_fix
    else {
      const messageWithFix = diagnosis.compiler_messages?.find(
        (msg) => msg.suggested_fix && msg.suggested_fix.trim()
      );
      if (messageWithFix) {
        suggestedCode = messageWithFix.suggested_fix!.trim();
        // Use the actual firmware code that was analyzed, not problem_observed text
        originalCode = firmwareCodeAnalyzed;
        isFullFileReplacement = false;
      }
    }

    if (suggestedCode) {
      return {
        originalCode,
        suggestedCode,
        language: getLanguageFromFilename(diffSourceFileNameForData),
        isFullFileReplacement,
      };
    }
    return null;
  }, [diagnosis, diffSourceFileNameForData, firmwareCodeAnalyzed]);

  // Derived state for diff preview
  const showSidePanel = Boolean(activeProject && isWideLayout && aiPanelOpen);

  // Auto-open diff preview when suggestion is available and user hasn't already closed it
  // Also resets userDismissedDiff when the active file changes (prevents stale suggestions)
  useEffect(() => {
    // Reset userDismissedDiff when file changes to allow auto-open for new suggestions
    if (diffSourceFileName !== activeFileName) {
      setUserDismissedDiff(false);
      setDiffSourceFileName(activeFileName ?? null);
    }
  }, [activeFileName, diffSourceFileName]);

  const handleToolbarApply = useCallback(() => {
    if (!diffData) return;
    setUserDismissedDiff(false);
    setDiffSourceFileName(activeFileName ?? null);
    if (showDiffPreview && applyFixActionRef.current) {
      applyFixActionRef.current();
      return;
    }
    pendingApplyRef.current = true;
    setShowDiffPreview(true);
  }, [activeFileName, diffData, showDiffPreview]);

  useEffect(() => {
    if (!showDiffPreview || !hasGuardedApplyAction || !pendingApplyRef.current) return;
    pendingApplyRef.current = false;
    applyFixActionRef.current?.();
  }, [showDiffPreview, hasGuardedApplyAction]);

  // Close handler that marks as user-dismissed to prevent auto-reopen
  const handleCloseDiffPreview = () => {
    setShowDiffPreview(false);
    setUserDismissedDiff(true);
  };

  const handlePreviewFix = useCallback(() => {
    if (!diffData) return;
    setDiffSourceFileName(activeFileName ?? null);
    setUserDismissedDiff(false);
    setShowDiffPreview(true);
  }, [activeFileName, diffData]);

  const registerApplyFixAction = useCallback((handler: (() => void) | null) => {
    applyFixActionRef.current = handler;
    setHasGuardedApplyAction(Boolean(handler));
  }, []);

  // Apply fix handler with safety validation using history
  const handleApplyFix = useCallback((suggestedCode: string) => {
    if (firmwareHistory) {
      firmwareHistory.applyFix(suggestedCode, "AI suggested fix");
    }
    setDiffSourceFileName(null); // Reset - new code is now the source
    showToast("Fix applied successfully", "success");
  }, [firmwareHistory, showToast]);

  // Export patch handler - generates and downloads unified diff
  const handleExportPatch = useCallback(() => {
    if (!diffData) return;
    try {
      const diff = generateUnifiedDiff(
        diffData.originalCode,
        diffData.suggestedCode,
        diffSourceFileNameForData || "source.c"
      );
      const blob = new Blob([formatUnifiedDiff(diff)], { type: "text/x-patch" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${activeFileName?.replace(/\.[^.]+$/, "") || "source"}.patch`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Patch exported successfully", "success");
    } catch (e) {
      console.error("Failed to export patch", e);
      showToast("Failed to export patch", "error");
    }
  }, [diffData, diffSourceFileNameForData, activeFileName, showToast]);

  // Undo fix handler using history
  const handleUndoFix = useCallback(() => {
    if (firmwareHistory) {
      return firmwareHistory.undo();
    }
    return null;
  }, [firmwareHistory]);

  // Redo fix handler using history
  const handleRedoFix = useCallback(() => {
    if (firmwareHistory) {
      return firmwareHistory.redo();
    }
    return null;
  }, [firmwareHistory]);

  const handleSaveLocal = useCallback(() => {
    if (!firmwareCode) return;
    const blob = new Blob([firmwareCode], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = activeFileName || "sketch.ino";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    showToast("Downloaded a local copy. Project save is not available.", "success");
  }, [activeFileName, firmwareCode, showToast]);

  const handleOpenSerialMonitor = useCallback(() => {
    setDiagnosticTab("monitor");
    setActiveNavTarget("serial");
    setIsDiagnosticsCollapsed(false);
  }, []);

  const handleExplain = useCallback(() => {
    setAiPanelOpen(true);
    requestAnimationFrame(() => {
      document.getElementById("ai-diagnosis-root")?.scrollIntoView({ block: "start" });
    });
  }, []);

  const handleRevert = useCallback(() => {
    if (!firmwareHistory) return;
    firmwareHistory.setCode(originalCodeRef.current, "revert");
    setDiffSourceFileName(null);
    showToast("Restored the original file contents", "success");
  }, [firmwareHistory, showToast]);

  const codeTabs = files
    .filter((file) => file.file_type === "code")
    .map((file) => ({ id: file.id, filename: file.filename }));
  const isDirty = Boolean(activeFileName) && firmwareCode !== originalCodeRef.current;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background">
      <WorkspaceHeader
        sidebarOpen={sidebarOpen}
        mobileSidebarOpen={mobileSidebarOpen}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
        onToggleMobileSidebar={() => setMobileSidebarOpen((open) => !open)}
        activeProject={activeProject}
        projects={projects}
        onSelectProject={handleSelectProject}
        onCreateProject={() => setCreateProjectDialogOpen(true)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        isAnalyzing={isAnalyzing}
        onAnalyze={handleAnalyze}
        canAnalyze={canAnalyze}
        analyzeDisabledReason={analyzeDisabledReason}
        hasDiagnosis={Boolean(diagnosis)}
        onOpenVoiceMode={() => setVoiceModeOpen(true)}
        selectedBoard={selectedBoard}
        onBoardChange={setSelectedBoard}
        isUploading={isUploading}
        onUploadFile={handleUpload}
        serialConnection={serialConnectionState}
        onOpenSerialMonitor={handleOpenSerialMonitor}
        onSave={handleSaveLocal}
        canSave={Boolean(firmwareCode)}
        canUndo={firmwareHistory?.canUndo ?? false}
        canRedo={firmwareHistory?.canRedo ?? false}
        onUndo={handleUndoFix}
        onRedo={handleRedoFix}
        canRevert={isDirty}
        onRevert={handleRevert}
        canExportPatch={Boolean(diffData)}
        onExportPatch={handleExportPatch}
        canPreviewFix={Boolean(diffData)}
        onPreviewFix={handlePreviewFix}
        canApplyFix={Boolean(diffData)}
        onApplyFix={handleToolbarApply}
        onToggleDiagnostics={() => setIsDiagnosticsCollapsed((collapsed) => !collapsed)}
      />

      {/* Mobile Drawer for Explorer */}
      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent
          side="left"
          className="w-80 p-0 bg-background/95 backdrop-blur-2xl border-border/60"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Project Files &amp; Sessions</SheetTitle>
          </SheetHeader>
          <ProjectFilesPanel
            files={files}
            selectedFileId={selectedFileId}
            isUploading={isUploading}
            onUpload={handleUpload}
            onSelectFile={async (id) => {
              if (await handleSelectFile(id)) {
                setMobileSidebarOpen(false);
              }
            }}
            onDeleteFile={handleDeleteFile}
            sessions={sessions}
            activeSessionId={activeSessionId}
            onSelectSession={(id) => {
              handleSelectSession(id);
              setMobileSidebarOpen(false);
            }}
            onDeleteSession={handleDeleteSession}
          />
        </SheetContent>
      </Sheet>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {isWideLayout && (
          <PremiumNav
            activeSessionCount={
              sessions.filter((session) => session.id === activeSessionId).length
            }
            hasUnsavedChanges={isDirty}
            activeTarget={activeNavTarget}
            onNavigate={handleWorkspaceNavigate}
            onCreateProject={() => setCreateProjectDialogOpen(true)}
            explorerOpen={sidebarOpen}
            onToggleExplorer={() => setSidebarOpen((open) => !open)}
            aiOpen={aiPanelOpen}
            onToggleAi={() => setAiPanelOpen((open) => !open)}
          />
        )}
        {sidebarOpen && isWideLayout && (
          <aside className="hidden w-60 shrink-0 border-r border-border lg:flex">
            <ProjectFilesPanel
              files={files}
              selectedFileId={selectedFileId}
              isUploading={isUploading}
              onUpload={handleUpload}
              onSelectFile={handleSelectFile}
              onDeleteFile={handleDeleteFile}
              sessions={sessions}
              activeSessionId={activeSessionId}
              onSelectSession={handleSelectSession}
              onDeleteSession={handleDeleteSession}
              activeFileName={activeFileName}
              compilerOutput={compilerOutput}
              serialLogs={serialLogs}
              onCollapse={() => setSidebarOpen(false)}
              className="w-full"
            />
          </aside>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {!activeProject && !loading ? (
          <div className="flex flex-col flex-1 items-center justify-center p-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-border/60 bg-card/60 text-muted-foreground shadow-sm mb-3">
              <FolderOpen className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-foreground">
              No Project Selected
            </h2>
            <p className="text-xs text-muted-foreground mt-1 max-w-xs">
              Select an existing embedded firmware project from the header or create a new one.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4 text-xs gap-1.5 border-border/60"
              onClick={() => setCreateProjectDialogOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Project</span>
            </Button>
          </div>
        ) : (
          <div className="flex flex-col flex-1 overflow-hidden">
            {showDiffPreview && diffData && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                role="dialog"
                aria-label="Fix preview"
              >
                <div className="flex h-[min(78vh,720px)] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xl">
                  <CodeDiffPreview
                    originalCode={diffData.originalCode}
                    suggestedCode={diffData.suggestedCode}
                    filename={activeFileName || "source.c"}
                    language={diffData.language}
                    onClose={handleCloseDiffPreview}
                    isFullFileReplacement={diffData.isFullFileReplacement}
                    currentCode={firmwareCode}
                    onApplyFix={handleApplyFix}
                    fixApplied={false}
                    onUndoFix={handleUndoFix}
                    onRedoFix={handleRedoFix}
                    canUndo={firmwareHistory?.canUndo ?? false}
                    canRedo={firmwareHistory?.canRedo ?? false}
                    suggestedCodeHash={computeSimpleHash(firmwareCodeAnalyzed)}
                    onExportPatch={handleExportPatch}
                    onApplyHandlerReady={registerApplyFixAction}
                    hideApplyButton
                  />
                </div>
              </div>
            )}

            <ResizablePanelGroup
              direction="horizontal"
              className="flex-1 min-h-0"
            >
              <ResizablePanel
                defaultSize={isWideLayout && showSidePanel ? 68 : 100}
                minSize={isWideLayout && showSidePanel ? 45 : 20}
                className="min-w-0 min-h-0"
              >
                <ResizablePanelGroup direction="vertical" className="flex-1 min-h-0">
                  <ResizablePanel defaultSize={74} minSize={35}>
                    <div className="flex h-full min-h-0 overflow-hidden">
                  <CodeWorkspace
                    value={firmwareCode}
                    onChange={(code) => firmwareHistory?.setCode(code, "manual_edit", { isAIFix: false })}
                    activeFileName={activeFileName}
                    onClear={() => firmwareHistory?.setCode("", "manual_edit", { isAIFix: false })}
                    canUndo={firmwareHistory?.canUndo ?? false}
                    canRedo={firmwareHistory?.canRedo ?? false}
                    onUndo={handleUndoFix}
                    onRedo={handleRedoFix}
                    onAnalyze={handleAnalyze}
                    isAnalyzing={isAnalyzing}
                    canAnalyze={canAnalyze}
                    analyzeDisabledReason={analyzeDisabledReason}
                    onOpenFiles={() => setMobileSidebarOpen(true)}
                    language={getLanguageFromFilename(activeFileName)}
                    onPreviewFix={handlePreviewFix}
                    canPreviewFix={Boolean(diffData)}
                    onApplyFix={() => applyFixActionRef.current?.()}
                    canApplyFix={showDiffPreview && Boolean(diffData) && hasGuardedApplyAction}
                    onRevert={handleRevert}
                    canRevert={Boolean(activeFileName) && firmwareCode !== originalCodeRef.current}
                    onExportPatch={handleExportPatch}
                    canExportPatch={Boolean(diffData)}
                    onToggleDiagnostics={() =>
                      setIsDiagnosticsCollapsed((collapsed) => !collapsed)
                    }
                    openFiles={codeTabs}
                    selectedFileId={selectedFileId}
                    onSelectOpenFile={(id) => {
                      void handleSelectFile(id);
                    }}
                    isDirty={isDirty}
                  />
                    </div>
                  </ResizablePanel>
                  <ResizableHandle withHandle />
                  <ResizablePanel
                    defaultSize={26}
                    minSize={12}
                    collapsible
                    collapsedSize={4}
                    ref={diagnosticsPanelRef}
                    className="min-h-0 border-t border-border bg-background"
                  >
                    <DiagnosticTabs
                      compilerOutput={compilerOutput}
                      onCompilerChange={setCompilerOutput}
                      serialLogs={serialLogs}
                      onSerialChange={setSerialLogs}
                      serialLogSources={serialLogSources}
                      onSerialLogSourcesChange={setSerialLogSources}
                      includeSerialLogsInAnalysis={includeSerialLogsInAnalysis}
                      onIncludeSerialLogsInAnalysisChange={setIncludeSerialLogsInAnalysis}
                      isCollapsed={isDiagnosticsCollapsed}
                      onToggleCollapse={() =>
                        setIsDiagnosticsCollapsed(!isDiagnosticsCollapsed)
                      }
                      activeTab={diagnosticTab}
                      onActiveTabChange={handleDiagnosticTabChange}
                      className="h-full rounded-none border-0"
                    />
                  </ResizablePanel>
                </ResizablePanelGroup>
              </ResizablePanel>

              {showSidePanel && (
                <>
                  <ResizableHandle withHandle />
                  <ResizablePanel
                    defaultSize={32}
                    minSize={25}
                    maxSize={50}
                    className="min-w-0"
                  >
                    <div className="flex h-full min-w-0 flex-col overflow-hidden border-l border-border bg-background">
                      <AIAnalysisPanel
                        diagnosis={diagnosis}
                        isAnalyzing={isAnalyzing}
                        sessionId={activeSessionId}
                        feedback={feedback}
                        onSubmitFeedback={handleSubmitFeedback}
                        error={analysisError}
                        onRetry={handleAnalyze}
                        activeFileName={activeFileName}
                        originalFirmwareCode={firmwareCodeAnalyzed}
                        onAnalyze={handleAnalyze}
                        canAnalyze={canAnalyze}
                        analyzeDisabledReason={analyzeDisabledReason}
                        onPreviewFix={handlePreviewFix}
                        canPreviewFix={Boolean(diffData)}
                        onApplyFix={handleToolbarApply}
                        canApplyFix={Boolean(diffData)}
                        onExplain={handleExplain}
                        embedDiffPreview={false}
                        onToggleCollapse={() => setAiPanelOpen(false)}
                      />
                    </div>
                  </ResizablePanel>
                </>
              )}
            </ResizablePanelGroup>
          </div>
        )}
        </div>
      </div>

      {/* Workspace Footer */}
      <WorkspaceFooter
        status={isAnalyzing ? "analyzing" : diagnosis ? "ready" : "idle"}
        selectedBoard={selectedBoard}
        serialConnection={serialConnectionState}
      />

      {/* Toast Notification */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
      <CreateProjectDialog
        open={createProjectDialogOpen}
        onOpenChange={setCreateProjectDialogOpen}
        onCreate={handleCreateProject}
      />
      <VoiceModeDialog open={voiceModeOpen} onOpenChange={setVoiceModeOpen} />
    </div>
  );
}
