"use client";

// Force dynamic rendering - this page fetches live data from API and uses Clerk auth
export const dynamic = "force-dynamic";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@clerk/nextjs";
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
  type VerifyCapabilitiesResponse,
  type VerifyDiagnostic,
} from "@/lib/api-client";
import {
  WorkspaceHeader,
  ProjectFilesPanel,
  CodeWorkspace,
  DiagnosticTabs,
  CodeDiffPreview,
  WorkspaceFooter,
  type SaveState,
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
import { DeleteProjectDialog } from "@/components/workspace/DeleteProjectDialog";
import { SaveAsDialog, type SaveDialogMode } from "@/components/workspace/SaveAsDialog";
import { UnsavedChangesDialog } from "@/components/workspace/UnsavedChangesDialog";
import { AIAnalysisPanel, type DiagnosisResult } from "@/components/ai";
import { VoiceModeDialog } from "@/components/ai/VoiceModeDialog";
import { useCodeHistory } from "@/components/ai/diff-types";
import { downloadTextFile, saveToComputerWithPicker } from "@/lib/file-download";
import { computeSimpleHash } from "@/lib/hash-utils";
import { generateUnifiedDiff, formatUnifiedDiff } from "@/lib/diff-utils";
import { getProjectFileType } from "@/lib/project-files";
import {
  browserVerifyEnvironmentIssue,
  browserVerifyFileIssue,
  boardVerifyUnavailableReason,
  browserVerifySupportedBoard,
  verifyInBrowser,
} from "@/lib/browser-verify/browser-verify";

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
        className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent"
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

const STORAGE_PROJECT_KEY = "embediq.activeProjectId";
const STORAGE_BOARD_KEY = "embediq.selectedBoard";
const fileStorageKey = (projectId: string) => `embediq.activeFileId.${projectId}`;
const PROJECT_LOAD_RETRY_DELAYS_MS = [500, 1500, 3000];

/** Temporary failures (auth still loading, network, 401 during token refresh, 5xx) are retried. */
function isTransientLoadError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { status?: unknown; code?: unknown; retryable?: unknown };
  if (err.retryable === true || err.code === "AUTH_NOT_READY") return true;
  const status = typeof err.status === "number" ? err.status : undefined;
  return status === 0 || status === 401 || (status !== undefined && status >= 500);
}

const VERIFIABLE_EXTENSIONS = [".ino", ".c", ".cpp", ".cc", ".cxx", ".h", ".hpp"];

export default function WorkspacePage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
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
  const [projectsLoadError, setProjectsLoadError] = useState<string | null>(null);
  const [projectsReloadKey, setProjectsReloadKey] = useState(0);
  const { isLoaded: authLoaded, isSignedIn, userId } = useAuth();
  const loadedUserIdRef = useRef<string | null>(null);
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
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveState>("idle");
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveDialogMode, setSaveDialogMode] = useState<SaveDialogMode>("save-as");
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [pendingProjectAction, setPendingProjectAction] = useState<
    { type: "switch"; projectId: string } | { type: "create" } | null
  >(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyDiagnostics, setVerifyDiagnostics] = useState<VerifyDiagnostic[]>([]);
  const [verifySummary, setVerifySummary] = useState<string | null>(null);
  const [verifyRanInBrowser, setVerifyRanInBrowser] = useState(false);
  const [browserEnvIssue, setBrowserEnvIssue] = useState<string | null>(null);
  useEffect(() => {
    setBrowserEnvIssue(browserVerifyEnvironmentIssue());
  }, []);
  const [verifyStatusMessage, setVerifyStatusMessage] = useState<string | null>(null);
  const [verifyCapabilities, setVerifyCapabilities] =
    useState<VerifyCapabilitiesResponse | null>(null);
  const fileListRequestIdRef = useRef(0);
  // Incremented whenever the Verify context (project, file, board) changes so that a compile
  // that finishes late cannot overwrite the panel with a result for a different context.
  const verifyRunIdRef = useRef(0);
  const firmwareCodeRef = useRef("");
  const lastVerifyOutputRef = useRef<string | null>(null);
  const isAnalyzingRef = useRef(false);
  const restoredFileProjectRef = useRef<string | null>(null);
  const activeProjectIdRef = useRef<string | null>(null);

  // Diff Preview State (for AI suggested fixes)
  const [showDiffPreview, setShowDiffPreview] = useState(false);
  // Track when user has explicitly closed the preview (prevents auto-reopen)
  const [userDismissedDiff, setUserDismissedDiff] = useState(false);
  // Track the source filename for the current diff suggestion (detects staleness)
  const [diffSourceFileName, setDiffSourceFileName] = useState<string | null>(null);
  const [fixApplied, setFixApplied] = useState(false);
  const originalCodeRef = useRef("");
  const applyFixActionRef = useRef<(() => void) | null>(null);
  const pendingApplyRef = useRef(false);
  const [hasGuardedApplyAction, setHasGuardedApplyAction] = useState(false);
  const diagnosticsPanelRef = useRef<ImperativePanelHandle | null>(null);
  const aiPanelRef = useRef<ImperativePanelHandle | null>(null);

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

  useEffect(() => {
    const panel = aiPanelRef.current;
    if (!panel) return;
    if (aiPanelOpen) {
      panel.expand(32);
    } else {
      panel.collapse();
    }
  }, [aiPanelOpen]);

  // Per-file code history using useCodeHistory hook
  // Always call the hook, but only use it when activeFileName is set
  const defaultHistory = useCodeHistory({
    initialCode: "",
    filename: activeFileName || "default.c",
    maxHistorySize: 50,
  });

  // Use history when we have a filename, otherwise use empty default
  // The editor always edits a buffer: an opened/saved file, or an untitled draft the user
  // typed or pasted. Without this, edits to an untitled buffer were dropped, so Analyze stayed
  // disabled even though Monaco showed the code.
  const firmwareHistory = defaultHistory;
  const setEditorCode = defaultHistory.setCode;
  const setEditorCodeRef = useRef(setEditorCode);
  setEditorCodeRef.current = setEditorCode;

  // Current firmware code from history
  const firmwareCode = firmwareHistory?.currentCode ?? "";

  // Load projects on initial mount and restore saved project/board/capabilities
  useEffect(() => {
    try {
      const savedBoard = window.localStorage.getItem(STORAGE_BOARD_KEY) as BoardType | null;
      if (savedBoard) {
        setSelectedBoard(savedBoard);
      }
    } catch {
      // Ignore storage access failures in private/test environments
    }

  }, []);

  // Load projects only once Clerk has resolved the session. On a direct refresh of /workspace
  // the Clerk client is still loading and getToken() returns null; requesting then would 401
  // and render an empty account. Temporary failures are retried and never clear valid state.
  useEffect(() => {
    if (!authLoaded || !isSignedIn || !userId) {
      setLoading(true);
      return;
    }
    const currentUserId: string = userId;

    if (loadedUserIdRef.current !== null && loadedUserIdRef.current !== currentUserId) {
      // A different account signed in: never show the previous account's data.
      setProjects([]);
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    setLoading(true);
    setProjectsLoadError(null);

    api.getVerifyCapabilities?.().then((caps) => {
      if (!cancelled) setVerifyCapabilities(caps);
    }).catch(() => null);

    async function loadProjects(attempt = 0) {
      try {
        const data = (await api.getProjects()) as Project[];
        if (cancelled) return;
        if (data.length > 0) {
          let savedProjectId: string | null = null;
          try {
            savedProjectId = window.localStorage.getItem(STORAGE_PROJECT_KEY);
          } catch {
            savedProjectId = null;
          }
          const matched = savedProjectId
            ? data.find((project) => project.id === savedProjectId)
            : undefined;
          const targetId = matched ? matched.id : data[0].id;
          for (const project of data) {
            project.active = project.id === targetId;
          }
        }
        loadedUserIdRef.current = currentUserId;
        setProjects(data);
        setLoading(false);
      } catch (e) {
        if (cancelled) return;
        if (isTransientLoadError(e) && attempt < PROJECT_LOAD_RETRY_DELAYS_MS.length) {
          retryTimer = setTimeout(() => {
            void loadProjects(attempt + 1);
          }, PROJECT_LOAD_RETRY_DELAYS_MS[attempt]);
          return;
        }
        console.error("Failed to load projects", e);
        // Keep whatever valid state we already had; show an error instead of an empty account.
        setProjectsLoadError(
          e instanceof Error && e.message
            ? e.message
            : "Could not load your projects."
        );
        setLoading(false);
      }
    }
    void loadProjects();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [api, authLoaded, isSignedIn, userId, projectsReloadKey]);

  const resetVerifyState = useCallback(() => {
    verifyRunIdRef.current += 1;
    setIsVerifying(false);
    setVerifyDiagnostics([]);
    setVerifySummary(null);
    setVerifyStatusMessage(null);
    setVerifyRanInBrowser(false);
    // Only drop compiler output that Verify produced; keep anything the user pasted.
    const verifyOutput = lastVerifyOutputRef.current;
    lastVerifyOutputRef.current = null;
    if (verifyOutput !== null) {
      setCompilerOutput((prev) => (prev === verifyOutput ? "" : prev));
    }
  }, []);

  const handleBoardChange = useCallback((board: BoardType) => {
    setSelectedBoard(board);
    resetVerifyState();
    try {
      window.localStorage.setItem(STORAGE_BOARD_KEY, board);
    } catch {
      // Ignore storage errors
    }
  }, [resetVerifyState]);

  const activeProject = projects.find((p) => p.active);
  activeProjectIdRef.current = activeProject?.id ?? null;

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

  // Clear all per-project editor, file, diagnostic, and session buffers cleanly
  const clearWorkspaceBuffers = useCallback(() => {
    setFiles([]);
    setSessions([]);
    setSelectedFileId(null);
    setActiveFileName(undefined);
    setEditorCodeRef.current("", "manual_edit", { isAIFix: false });
    originalCodeRef.current = "";
    setCompilerOutput("");
    setVerifyDiagnostics([]);
    setVerifySummary(null);
    setVerifyStatusMessage(null);
    setSerialLogs("");
    setSerialLogSources([]);
    setDiagnosis(null);
    setAnalysisError(null);
    setFeedback(null);
    setActiveSessionId(null);
    setFirmwareCodeAnalyzed("");
    setShowDiffPreview(false);
    setUserDismissedDiff(false);
    setDiffSourceFileName(null);
    setFixApplied(false);
    setSaveStatus("idle");
  }, []);

  // Load files and sessions when active project changes
  useEffect(() => {
    if (!activeProject) {
      clearWorkspaceBuffers();
      restoredFileProjectRef.current = null;
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_PROJECT_KEY, activeProject.id);
    } catch {
      // Ignore storage errors
    }

    let cancelled = false;
    const projectIdForEffect = activeProject.id;
    const fileRequestId = ++fileListRequestIdRef.current;
    async function loadProjectData() {
      try {
        const [filesData, sessionsData] = await Promise.all([
          api.listFiles(projectIdForEffect),
          api.listSessions(projectIdForEffect),
        ]);
        if (!cancelled && activeProjectIdRef.current === projectIdForEffect) {
          if (fileListRequestIdRef.current === fileRequestId) {
            setFiles(filesData);
            if (restoredFileProjectRef.current !== projectIdForEffect) {
              restoredFileProjectRef.current = projectIdForEffect;
              let savedFileId: string | null = null;
              try {
                savedFileId = window.localStorage.getItem(fileStorageKey(projectIdForEffect));
              } catch {
                savedFileId = null;
              }
              const savedCodeFile = savedFileId
                ? filesData.find((f) => f.id === savedFileId && f.file_type === "code")
                : undefined;
              if (savedCodeFile) {
                try {
                  const contentRes = await api.getFileContent(
                    projectIdForEffect,
                    savedCodeFile.id
                  );
                  if (
                    !cancelled &&
                    fileListRequestIdRef.current === fileRequestId &&
                    activeProjectIdRef.current === projectIdForEffect
                  ) {
                    setSelectedFileId(savedCodeFile.id);
                    setActiveFileName(contentRes.metadata.filename);
                    setEditorCodeRef.current(contentRes.content, "manual_edit", { isAIFix: false });
                    originalCodeRef.current = contentRes.content;
                    setFixApplied(false);
                    setSaveStatus("saved");
                  }
                } catch {
                  // Ignore restore failure if file is unavailable
                }
              }
            }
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
  }, [activeProject, api, clearWorkspaceBuffers]);

  const executeProjectSwitch = useCallback(
    (id: string) => {
      try {
        window.localStorage.setItem(STORAGE_PROJECT_KEY, id);
      } catch {
        // Ignore storage errors
      }
      restoredFileProjectRef.current = null;
      clearWorkspaceBuffers();
      setProjects((current) => current.map((p) => ({ ...p, active: p.id === id })));
      setActiveNavTarget("workspace");
    },
    [clearWorkspaceBuffers]
  );

  // Project Actions
  const handleCreateProject = async (name: string, description?: string) => {
    const newProject = await api.createProject(name, description);
    try {
      window.localStorage.setItem(STORAGE_PROJECT_KEY, newProject.id);
    } catch {
      // Ignore storage errors
    }
    // Strict project isolation: never carry previous project's buffers, tabs, or AI results into a newly created project
    restoredFileProjectRef.current = newProject.id;
    clearWorkspaceBuffers();
    setProjects((currentProjects) => [
      { ...newProject, active: true },
      ...currentProjects.map((project) => ({ ...project, active: false })),
    ]);
    setActiveNavTarget("workspace");
    showToast(`Created ${newProject.name}`, "success");
  };

  const requestCreateProject = useCallback(() => {
    const dirtyNow =
      Boolean(activeProject) &&
      (Boolean(activeFileName) || Boolean(firmwareCode.trim())) &&
      firmwareCode !== originalCodeRef.current;
    if (dirtyNow) {
      setPendingProjectAction({ type: "create" });
      return;
    }
    setCreateProjectDialogOpen(true);
  }, [activeFileName, activeProject, firmwareCode]);

  const handleSelectProject = (id: string) => {
    if (id === activeProject?.id) return;
    const dirtyNow =
      (Boolean(activeFileName) || Boolean(firmwareCode.trim())) &&
      firmwareCode !== originalCodeRef.current;
    if (dirtyNow) {
      setPendingProjectAction({ type: "switch", projectId: id });
      return;
    }
    executeProjectSwitch(id);
  };

  const handleConfirmDeleteProject = useCallback(
    async (projectId: string) => {
      const target = projects.find((p) => p.id === projectId);
      await api.deleteProject(projectId);

      try {
        window.localStorage.removeItem(fileStorageKey(projectId));
        if (window.localStorage.getItem(STORAGE_PROJECT_KEY) === projectId) {
          window.localStorage.removeItem(STORAGE_PROJECT_KEY);
        }
      } catch {
        // Ignore storage errors
      }

      const remaining = projects.filter((p) => p.id !== projectId);
      const deletingActive = activeProject?.id === projectId;

      if (deletingActive) {
        clearWorkspaceBuffers();
        restoredFileProjectRef.current = null;
        const nextProject = remaining[0];
        if (nextProject) {
          try {
            window.localStorage.setItem(STORAGE_PROJECT_KEY, nextProject.id);
          } catch {
            // Ignore storage errors
          }
          setProjects(remaining.map((p, index) => ({ ...p, active: index === 0 })));
        } else {
          setProjects([]);
        }
      } else {
        setProjects(remaining);
      }

      showToast(
        `Deleted project ${target?.name ?? projectId}`,
        "success"
      );
    },
    [activeProject?.id, api, clearWorkspaceBuffers, projects, showToast]
  );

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
          ...prev.filter(
            (existing) =>
              existing.id !== uploaded.id && existing.filename !== uploaded.filename
          ),
        ]);

        if (uploaded.file_type === "code") {
          const hasUnsavedChanges =
            (Boolean(activeFileName) || Boolean(firmwareCode.trim())) &&
            firmwareCode !== originalCodeRef.current;
          if (
            hasUnsavedChanges &&
            !window.confirm(
              `Open ${uploaded.filename}? Unsaved changes in ${activeFileName ?? "the untitled draft"} will be lost.`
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
          setVerifyDiagnostics([]);
          setVerifySummary(null);
          setVerifyStatusMessage(null);
          setActiveNavTarget("editor");
          try {
            window.localStorage.setItem(fileStorageKey(activeProject.id), uploaded.id);
          } catch {
            // Ignore storage errors
          }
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
            (Boolean(activeFileName) || Boolean(firmwareCode.trim())) &&
            firmwareCode !== originalCodeRef.current;
          if (
            hasUnsavedChanges &&
            !window.confirm(
              `Open ${metadata.filename}? Unsaved changes in ${activeFileName ?? "the untitled draft"} will be lost.`
            )
          ) {
            return false;
          }

          setSelectedFileId(fileId);
          setActiveFileName(metadata.filename);
          setEditorCode(content, "manual_edit", { isAIFix: false });
          originalCodeRef.current = content;
          setFixApplied(false);
          setVerifyDiagnostics([]);
          setVerifySummary(null);
          setVerifyStatusMessage(null);
          setActiveNavTarget("editor");
          try {
            window.localStorage.setItem(fileStorageKey(activeProject.id), fileId);
          } catch {
            // Ignore storage errors
          }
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
        if (selectedFileId === fileId) {
          setSelectedFileId(null);
          try {
            window.localStorage.removeItem(fileStorageKey(activeProject.id));
          } catch {
            // Ignore storage errors
          }
        }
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
    setAiPanelOpen(true);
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
    setFixApplied(false);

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
      setFixApplied(false);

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
          setEditorCode(loadedCode, "manual_edit", { isAIFix: false });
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
      ? "Type or paste code, open a source file, or add compiler output or serial logs."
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
    setFixApplied(true);
    setShowDiffPreview(false);
    setUserDismissedDiff(true);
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

  const persistCodeToProject = useCallback(
    async ({
      requestedFilename,
      forceNewFile = false,
    }: {
      requestedFilename?: string;
      forceNewFile?: boolean;
    } = {}): Promise<boolean> => {
      if (!activeProject) {
        showToast("Select or create a project before saving.", "error");
        return false;
      }
      if (!firmwareCode.trim()) {
        showToast("Cannot save an empty file to the project.", "error");
        return false;
      }

      const targetProjectId = activeProject.id;
      const targetProjectName = activeProject.name;
      const resolvedFilename = requestedFilename?.trim() || activeFileName;
      if (!resolvedFilename) {
        setSaveDialogMode("name-new");
        setSaveDialogOpen(true);
        return false;
      }

      const matchingExisting = forceNewFile
        ? undefined
        : files.find(
            (file) =>
              file.project_id === targetProjectId &&
              ((selectedFileId && file.id === selectedFileId && file.file_type === "code") ||
                (file.file_type === "code" && file.filename === resolvedFilename))
          );
      const existingFileId = matchingExisting?.id ?? null;

      setIsSaving(true);
      setSaveStatus("saving");
      try {
        const saved =
          existingFileId && api.updateFile
            ? await api.updateFile(
                targetProjectId,
                existingFileId,
                firmwareCode,
                resolvedFilename
              )
            : await api.uploadFile(
                targetProjectId,
                new File([firmwareCode], resolvedFilename, { type: "text/plain" })
              );

        if (activeProjectIdRef.current !== targetProjectId) {
          return true;
        }

        setFiles((prev) => [
          saved,
          ...prev.filter(
            (existing) =>
              existing.id !== saved.id && existing.filename !== saved.filename
          ),
        ]);
        setSelectedFileId(saved.id);
        setActiveFileName(saved.filename);
        originalCodeRef.current = firmwareCode;
        setSaveStatus("saved");
        try {
          window.localStorage.setItem(fileStorageKey(targetProjectId), saved.id);
        } catch {
          // Ignore storage errors
        }
        showToast(`Saved to EmbedIQ → ${targetProjectName} / ${saved.filename}`, "success");
        return true;
      } catch (e) {
        console.error("Failed to save file to project", e);
        setSaveStatus("error");
        const msg =
          e instanceof Error ? e.message : "Failed to save file to project.";
        showToast(msg, "error");
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [activeFileName, activeProject, api, files, firmwareCode, selectedFileId, showToast]
  );

  const handleSaveProject = useCallback(async () => {
    await persistCodeToProject();
  }, [persistCodeToProject]);

  const handleOpenSaveAs = useCallback(() => {
    if (!firmwareCode.trim()) {
      showToast("Open or write code before running Save As.", "error");
      return;
    }
    setSaveDialogMode("save-as");
    setSaveDialogOpen(true);
  }, [firmwareCode, showToast]);

  const handleSaveAsToProject = useCallback(
    async (newFilename: string) => {
      const ok = await persistCodeToProject({
        requestedFilename: newFilename,
        forceNewFile: true,
      });
      if (!ok) {
        throw new Error("Could not save new file to project.");
      }
    },
    [persistCodeToProject]
  );

  const handleSaveAsToComputer = useCallback(
    async (newFilename: string) => {
      const result = await saveToComputerWithPicker(newFilename, firmwareCode);
      if (result.status === "saved") {
        showToast(`Saved ${result.filename} to your computer`, "success");
      } else if (result.status === "downloaded") {
        showToast(`Downloaded ${result.filename} to computer`, "success");
      }
    },
    [firmwareCode, showToast]
  );

  const handleDownloadCurrentFile = useCallback(() => {
    if (!firmwareCode.trim() && !activeFileName) {
      showToast("Open or write a file before downloading.", "error");
      return;
    }
    const targetName = activeFileName || "sketch.ino";
    downloadTextFile(targetName, firmwareCode);
    showToast(`Downloaded ${targetName} to computer`, "success");
  }, [activeFileName, firmwareCode, showToast]);

  const handleDownloadProjectFile = useCallback(
    async (fileId: string) => {
      if (!activeProject) return;
      if (fileId === selectedFileId && activeFileName) {
        downloadTextFile(activeFileName, firmwareCode);
        showToast(`Downloaded ${activeFileName} to computer`, "success");
        return;
      }
      try {
        const res = await api.getFileContent(activeProject.id, fileId);
        downloadTextFile(res.metadata.filename, res.content);
        showToast(`Downloaded ${res.metadata.filename} to computer`, "success");
      } catch (e) {
        console.error("Failed to download file", e);
        showToast("Failed to download file from project", "error");
      }
    },
    [activeFileName, activeProject, api, firmwareCode, selectedFileId, showToast]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key !== "s") return;
      event.preventDefault();
      if (event.shiftKey) {
        handleOpenSaveAs();
      } else {
        void handleSaveProject();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleOpenSaveAs, handleSaveProject]);

  const activeVerifyExtension = activeFileName
    ? VERIFIABLE_EXTENSIONS.some((ext) => activeFileName.toLowerCase().endsWith(ext))
    : false;
  const boardVerifyCapability = useMemo(
    () =>
      selectedBoard && verifyCapabilities
        ? verifyCapabilities.boards.find((b) => b.board_type === selectedBoard)
        : undefined,
    [selectedBoard, verifyCapabilities]
  );
  // Arduino Uno compiles in the browser (WebAssembly worker) when the server has no compiler.
  // The server never runs a compiler for this path; ESP32 and other boards are unchanged.
  const useBrowserVerify = Boolean(
    selectedBoard &&
      browserVerifySupportedBoard(selectedBoard) &&
      !(boardVerifyCapability && boardVerifyCapability.supported)
  );
  const browserVerifyIssue = useBrowserVerify
    ? browserVerifyFileIssue(activeFileName) ?? browserEnvIssue
    : null;
  const canVerify = Boolean(
    activeProject &&
      selectedBoard &&
      firmwareCode.trim() &&
      (!activeFileName || activeVerifyExtension) &&
      (useBrowserVerify
        ? !browserVerifyIssue
        : boardVerifyCapability
          ? boardVerifyCapability.supported
          : true)
  );
  const verifyDisabledReason = !activeProject
    ? "Select or create a project before verifying."
    : !firmwareCode.trim()
      ? "Open or write source code before verifying."
      : activeFileName && !activeVerifyExtension
        ? `Verification supports .ino, .c, .cpp, and .h files (${activeFileName} is unsupported).`
        : !selectedBoard
          ? "Select a target board (Arduino Uno, Arduino Mega, or ESP32) to verify."
          : useBrowserVerify && browserVerifyIssue
            ? browserVerifyIssue
            : !useBrowserVerify && boardVerifyCapability && !boardVerifyCapability.supported
            ? boardVerifyUnavailableReason(selectedBoard, boardVerifyCapability.reason)
            : undefined;

  // Say why a selected board cannot be verified, visibly (tooltips don't show on touch screens).
  const boardUnavailableReason =
    selectedBoard && !useBrowserVerify && boardVerifyCapability && !boardVerifyCapability.supported
      ? boardVerifyUnavailableReason(selectedBoard, boardVerifyCapability.reason)
      : null;
  useEffect(() => {
    if (!boardUnavailableReason) return;
    setVerifySummary(boardUnavailableReason);
    setVerifyStatusMessage("Verify unavailable for this board");
  }, [boardUnavailableReason]);

  const handleVerifyUnavailable = useCallback(() => {
    if (verifyDisabledReason) showToast(verifyDisabledReason, "error");
  }, [showToast, verifyDisabledReason]);

  useEffect(() => {
    firmwareCodeRef.current = firmwareCode;
  }, [firmwareCode]);

  // Switching project or file invalidates any compile still running for the old context.
  useEffect(() => {
    verifyRunIdRef.current += 1;
    setIsVerifying(false);
  }, [activeProject?.id, activeFileName]);

  const handleVerify = useCallback(async () => {
    if (!activeProject || !selectedBoard || !firmwareCode.trim()) {
      showToast(
        verifyDisabledReason || "Select a project, board, and source file first.",
        "error"
      );
      return;
    }

    const runId = ++verifyRunIdRef.current;
    const isCurrent = () => runId === verifyRunIdRef.current;
    const sourceSnapshot = firmwareCode;
    setIsVerifying(true);
    setVerifyDiagnostics([]);
    setVerifySummary(null);
    setVerifyStatusMessage("Verifying...");
    try {
      const result = useBrowserVerify
        ? await verifyInBrowser(activeFileName || "sketch.ino", sourceSnapshot, (label) => {
            if (isCurrent()) setVerifyStatusMessage(label);
          })
        : await api.verifyProject(activeProject.id, {
            board_type: selectedBoard,
            filename: activeFileName || "sketch.ino",
            content: sourceSnapshot,
          });
      // Drop results for a project, file or board the user has since moved away from.
      if (!isCurrent()) return;
      if (firmwareCodeRef.current !== sourceSnapshot) {
        setVerifySummary("The code changed while Verify was running. Run Verify again.");
        setVerifyStatusMessage("Verify outdated");
        return;
      }
      setVerifyRanInBrowser(useBrowserVerify && result.available);

      lastVerifyOutputRef.current = result.compiler_output;
      setCompilerOutput(result.compiler_output);
      setVerifyDiagnostics(result.diagnostics);
      setDiagnosticTab("compiler");
      setIsDiagnosticsCollapsed(false);

      if (!result.available || !result.supported) {
        const reason = boardVerifyUnavailableReason(selectedBoard, result.unavailable_reason);
        setVerifySummary(reason);
        setVerifyStatusMessage("Verify unavailable");
        showToast(reason, "error");
        return;
      }

      const elapsedSec = (result.duration_ms / 1000).toFixed(1);
      if (result.success) {
        const warningCount = result.diagnostics.filter(
          (diag) => diag.severity === "warning"
        ).length;
        const sizeLabel =
          typeof result.program_bytes === "number"
            ? ` · ${result.program_bytes} B program`
            : "";
        setVerifySummary(
          `Verify passed (${result.toolchain ?? "compiler"} · ${result.fqbn ?? result.board_type}${sizeLabel}${
            warningCount > 0 ? ` · ${warningCount} warnings` : ""
          })`
        );
        setVerifyStatusMessage(`Verify passed (${elapsedSec}s)`);
        showToast(`Verification passed (${elapsedSec}s)`, "success");
      } else {
        const errorCount = result.diagnostics.filter(
          (diag) => diag.severity === "error"
        ).length;
        const summaryLabel =
          errorCount > 0
            ? `Verify failed (${errorCount} error${errorCount === 1 ? "" : "s"})`
            : "Verify failed";
        setVerifySummary(
          `${summaryLabel} (${result.toolchain ?? "compiler"} · ${result.fqbn ?? result.board_type})`
        );
        setVerifyStatusMessage(summaryLabel);
        showToast("Compiler verification failed — inspect Console diagnostics", "error");
      }
    } catch (e) {
      if (!isCurrent()) return;
      console.error("Compiler verification failed", e);
      const msg =
        e instanceof Error ? e.message : "Failed to verify source code.";
      setVerifySummary(msg);
      setVerifyStatusMessage("Verify error");
      showToast(msg, "error");
    } finally {
      if (isCurrent()) setIsVerifying(false);
    }
  }, [
    activeFileName,
    activeProject,
    api,
    firmwareCode,
    selectedBoard,
    showToast,
    useBrowserVerify,
    verifyDisabledReason,
  ]);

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
    setFixApplied(false);
    setDiffSourceFileName(null);
    showToast("Restored the original file contents", "success");
  }, [firmwareHistory, showToast]);

  const codeTabs = useMemo(() => {
    const byFilename = new Map<string, { id: string; filename: string }>();
    for (const file of files) {
      if (file.file_type !== "code") continue;
      const existing = byFilename.get(file.filename);
      if (!existing || file.id === selectedFileId) {
        byFilename.set(file.filename, { id: file.id, filename: file.filename });
      }
    }
    return Array.from(byFilename.values());
  }, [files, selectedFileId]);
  const isDirty =
    (Boolean(activeFileName) || Boolean(firmwareCode.trim())) &&
    firmwareCode !== originalCodeRef.current;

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
        onCreateProject={requestCreateProject}
        onDeleteProject={(project) => setProjectToDelete(project)}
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
        onBoardChange={handleBoardChange}
        isUploading={isUploading}
        onUploadFile={handleUpload}
        serialConnection={serialConnectionState}
        onOpenSerialMonitor={handleOpenSerialMonitor}
        onSave={handleSaveProject}
        canSave={Boolean(activeProject && firmwareCode.trim())}
        isSaving={isSaving}
        onSaveAs={handleOpenSaveAs}
        canSaveAs={Boolean(firmwareCode.trim())}
        onDownload={handleDownloadCurrentFile}
        canDownload={Boolean(firmwareCode.trim() || activeFileName)}
        onVerify={handleVerify}
        canVerify={canVerify}
        isVerifying={isVerifying}
        verifyDisabledReason={verifyDisabledReason}
        onVerifyUnavailable={handleVerifyUnavailable}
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
        aiPanelOpen={aiPanelOpen}
        onToggleAiPanel={() => setAiPanelOpen((open) => !open)}
      />

      {/* Mobile Drawer for AI Diagnostics */}
      {!isWideLayout && (
        <Sheet open={aiPanelOpen} onOpenChange={setAiPanelOpen}>
          <SheetContent
            side="right"
            className="w-[92vw] max-w-md border-border bg-background p-0"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>AI Diagnostic Intelligence</SheetTitle>
            </SheetHeader>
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
          </SheetContent>
        </Sheet>
      )}

      {/* Mobile Drawer for Explorer */}
      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent
          side="left"
          className="w-[85vw] max-w-80 p-0 bg-background/95 backdrop-blur-2xl border-border/60"
          // Don't auto-focus the first control: on touch screens that pops its tooltip open.
          onOpenAutoFocus={(event) => event.preventDefault()}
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
            onDownloadFile={handleDownloadProjectFile}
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
              onDownloadFile={handleDownloadProjectFile}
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
        {!activeProject && loading ? (
          <div
            className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground"
            role="status"
            aria-live="polite"
          >
            Loading your workspace…
          </div>
        ) : !activeProject && projectsLoadError ? (
          <div className="flex flex-col flex-1 items-center justify-center p-6 text-center" role="alert">
            <AlertCircle className="mb-3 h-6 w-6 text-muted-foreground" />
            <h2 className="text-base font-semibold text-foreground">Couldn&apos;t load your projects</h2>
            <p className="text-xs text-muted-foreground mt-1 max-w-xs">{projectsLoadError}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4 text-xs"
              onClick={() => setProjectsReloadKey((key) => key + 1)}
            >
              Retry
            </Button>
          </div>
        ) : !activeProject ? (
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
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {showDiffPreview && diffData && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
                role="dialog"
                aria-modal="true"
                aria-label="Fix preview"
                onClick={handleCloseDiffPreview}
              >
                <div
                  className="relative flex h-[min(78vh,720px)] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xl"
                  onClick={(event) => event.stopPropagation()}
                >
                  <CodeDiffPreview
                    originalCode={diffData.originalCode}
                    suggestedCode={diffData.suggestedCode}
                    filename={activeFileName || "source.c"}
                    language={diffData.language}
                    onClose={handleCloseDiffPreview}
                    isFullFileReplacement={diffData.isFullFileReplacement}
                    currentCode={firmwareCode}
                    onApplyFix={handleApplyFix}
                    fixApplied={fixApplied}
                    onUndoFix={handleUndoFix}
                    onRedoFix={handleRedoFix}
                    canUndo={firmwareHistory?.canUndo ?? false}
                    canRedo={firmwareHistory?.canRedo ?? false}
                    suggestedCodeHash={computeSimpleHash(firmwareCodeAnalyzed.replace(/\r\n?/g, "\n"))}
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
                    onChange={(code) => {
                      firmwareHistory?.setCode(code, "manual_edit", { isAIFix: false });
                      if (verifyStatusMessage) {
                        setVerifyStatusMessage(null);
                      }
                    }}
                    activeFileName={activeFileName}
                    onClear={() => {
                      firmwareHistory?.setCode("", "manual_edit", { isAIFix: false });
                      setVerifyDiagnostics([]);
                      setVerifySummary(null);
                      setVerifyStatusMessage(null);
                    }}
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
                    onCollapse={() => setIsDiagnosticsCollapsed(true)}
                    onExpand={() => setIsDiagnosticsCollapsed(false)}
                    className="min-h-0 border-t border-border bg-background"
                  >
                    <DiagnosticTabs
                      compilerOutput={compilerOutput}
                      onCompilerChange={setCompilerOutput}
                      verifyDiagnostics={verifyDiagnostics}
                      verifySummary={verifySummary}
                      verifyRanInBrowser={verifyRanInBrowser}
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

              {activeProject && isWideLayout && (
                <>
                  <ResizableHandle
                    withHandle={showSidePanel}
                    className={!showSidePanel ? "hidden" : ""}
                  />
                  <ResizablePanel
                    ref={aiPanelRef}
                    defaultSize={0}
                    minSize={25}
                    maxSize={50}
                    collapsible
                    collapsedSize={0}
                    onCollapse={() => setAiPanelOpen(false)}
                    onExpand={() => setAiPanelOpen(true)}
                    className={!showSidePanel ? "hidden" : "min-h-0 min-w-0"}
                  >
                    <div
                      className={
                        showSidePanel
                          ? "flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-l border-border bg-background"
                          : "hidden"
                      }
                      hidden={!showSidePanel}
                    >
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
        statusMessage={verifyStatusMessage ?? undefined}
        projectName={activeProject?.name}
        filename={activeFileName}
        isDirty={isDirty}
        saveStatus={saveStatus}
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
      <SaveAsDialog
        open={saveDialogOpen}
        mode={saveDialogMode}
        initialFilename={activeFileName || "sketch.ino"}
        projectName={activeProject?.name}
        existingProjectFilenames={files.map((file) => file.filename)}
        onOpenChange={setSaveDialogOpen}
        onConfirmProjectSave={handleSaveAsToProject}
        onConfirmComputerSave={handleSaveAsToComputer}
      />
      <DeleteProjectDialog
        open={Boolean(projectToDelete)}
        project={projectToDelete}
        onOpenChange={(open) => {
          if (!open) setProjectToDelete(null);
        }}
        onConfirmDelete={handleConfirmDeleteProject}
      />
      <UnsavedChangesDialog
        open={Boolean(pendingProjectAction)}
        filename={activeFileName}
        projectName={activeProject?.name}
        targetDescription={
          pendingProjectAction?.type === "create"
            ? "create a new project"
            : "switch projects"
        }
        isSaving={isSaving}
        onSaveAndContinue={async () => {
          const action = pendingProjectAction;
          if (!action) return;
          const saved = await persistCodeToProject();
          if (!saved) return;
          setPendingProjectAction(null);
          if (action.type === "switch") {
            executeProjectSwitch(action.projectId);
          } else {
            setCreateProjectDialogOpen(true);
          }
        }}
        onDiscardAndContinue={() => {
          const action = pendingProjectAction;
          setPendingProjectAction(null);
          if (!action) return;
          if (action.type === "switch") {
            executeProjectSwitch(action.projectId);
          } else {
            setCreateProjectDialogOpen(true);
          }
        }}
        onCancel={() => setPendingProjectAction(null)}
      />
      <VoiceModeDialog open={voiceModeOpen} onOpenChange={setVoiceModeOpen} />
    </div>
  );
}
