import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import WorkspacePage from "@/app/workspace/page";

const mocks = vi.hoisted(() => ({
  getProjects: vi.fn(),
  createProject: vi.fn(),
  deleteProject: vi.fn(),
  listFiles: vi.fn(),
  listSessions: vi.fn(),
  uploadFile: vi.fn(),
  updateFile: vi.fn(),
  getFileContent: vi.fn(),
  verifyProject: vi.fn(),
  getVerifyCapabilities: vi.fn(),
  createSession: vi.fn(),
  deleteFile: vi.fn(),
  getSession: vi.fn(),
  getFeedback: vi.fn(),
  deleteSession: vi.fn(),
  submitFeedback: vi.fn(),
}));

const authState = vi.hoisted(() => ({
  current: { isLoaded: true, isSignedIn: true, userId: "user-1" } as {
    isLoaded: boolean;
    isSignedIn: boolean | undefined;
    userId: string | null;
  },
}));

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => authState.current,
}));

vi.mock("@/lib/api-client", () => ({
  useApiClient: () => mocks,
}));

vi.mock("@/components/workspace", () => ({
  WorkspaceHeader: ({
    activeProject,
    projects = [],
    onSelectProject,
    onCreateProject,
    onDeleteProject,
    canAnalyze,
    onAnalyze,
    onToggleMobileSidebar,
    canSave,
    onSave,
    canSaveAs,
    onSaveAs,
    canDownload,
    onDownload,
    canVerify,
    onVerify,
    verifyDisabledReason,
    onBoardChange,
  }: {
    activeProject?: { id: string; name: string };
    projects?: Array<{ id: string; name: string }>;
    onSelectProject?: (id: string) => void;
    onCreateProject?: () => void;
    onDeleteProject?: (project: { id: string; name: string }) => void;
    canAnalyze: boolean;
    onAnalyze: () => void;
    onToggleMobileSidebar: () => void;
    canSave?: boolean;
    onSave?: () => void;
    canSaveAs?: boolean;
    onSaveAs?: () => void;
    canDownload?: boolean;
    onDownload?: () => void;
    canVerify?: boolean;
    onVerify?: () => void;
    verifyDisabledReason?: string;
    onBoardChange?: (board: "esp32" | "arduino-uno" | "stm32") => void;
  }) => (
    <header>
      <span data-testid="active-project-name">{activeProject?.name ?? ""}</span>
      <button type="button" onClick={onToggleMobileSidebar}>
        Open file explorer
      </button>
      <button type="button" onClick={() => onCreateProject?.()}>
        New Project
      </button>
      {projects.map((proj) => (
        <button key={proj.id} type="button" onClick={() => onSelectProject?.(proj.id)}>
          Switch {proj.name}
        </button>
      ))}
      {activeProject && (
        <button type="button" onClick={() => onDeleteProject?.(activeProject)}>
          Delete Active Project
        </button>
      )}
      <button type="button" onClick={() => onBoardChange?.("arduino-uno")}>
        Select Arduino Uno
      </button>
      <button type="button" onClick={() => onBoardChange?.("stm32")}>
        Select STM32
      </button>
      <button type="button" disabled={!canSave} onClick={onSave}>
        Save
      </button>
      <button type="button" disabled={!canSaveAs} onClick={onSaveAs}>
        Save As
      </button>
      <button type="button" disabled={!canDownload} onClick={onDownload}>
        Download
      </button>
      <button
        type="button"
        disabled={!canVerify}
        title={verifyDisabledReason}
        onClick={onVerify}
      >
        Verify
      </button>
      <button type="button" aria-label="Analyze with AI" disabled={!canAnalyze} onClick={onAnalyze}>
        Analyze
      </button>
    </header>
  ),
  ProjectFilesPanel: ({
    files,
    onUpload,
    onSelectFile,
  }: {
    files: Array<{ id: string; filename: string }>;
    onUpload: (file: File) => void;
    onSelectFile: (id: string) => void;
  }) => (
    <div>
      <input
        type="file"
        aria-label="Upload source file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void onUpload(file);
        }}
      />
      {files.map((file) => (
        <button key={file.id} type="button" onClick={() => onSelectFile(file.id)}>
          {file.filename}
        </button>
      ))}
    </div>
  ),
  CodeWorkspace: ({
    value,
    onChange,
    activeFileName,
    language,
    canAnalyze,
    onAnalyze,
  }: {
    value: string;
    onChange: (value: string) => void;
    activeFileName?: string;
    language: string;
    canAnalyze: boolean;
    onAnalyze: () => void;
  }) => (
    <section>
      <span data-testid="active-file-name">{activeFileName}</span>
      <span data-testid="editor-language">{language}</span>
      <textarea
        aria-label="Monaco Editor"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <button type="button" aria-label="Analyze editor" disabled={!canAnalyze} onClick={onAnalyze}>
        Analyze
      </button>
    </section>
  ),
  DiagnosticTabs: ({
    compilerOutput,
    verifyDiagnostics = [],
    verifySummary,
    serialLogs,
    onSerialChange,
    includeSerialLogsInAnalysis,
    onIncludeSerialLogsInAnalysisChange,
  }: {
    compilerOutput: string;
    verifyDiagnostics?: Array<{ file: string; line: number | null; severity: string; message: string }>;
    verifySummary?: string | null;
    serialLogs: string;
    onSerialChange: (value: string) => void;
    includeSerialLogsInAnalysis: boolean;
    onIncludeSerialLogsInAnalysisChange: (include: boolean) => void;
  }) => (
    <div>
      {verifySummary && <div data-testid="verify-summary">{verifySummary}</div>}
      <pre data-testid="compiler-output">{compilerOutput}</pre>
      {verifyDiagnostics.map((d, idx) => (
        <div key={idx} data-testid="verify-diagnostic">
          {`${d.severity}:${d.file}:${d.line}:${d.message}`}
        </div>
      ))}
      <textarea
        aria-label="Serial / UART Logs"
        value={serialLogs}
        onChange={(event) => onSerialChange(event.target.value)}
      />
      <input
        type="checkbox"
        aria-label="Include serial logs in AI analysis"
        checked={includeSerialLogsInAnalysis}
        onChange={(event) => onIncludeSerialLogsInAnalysisChange(event.target.checked)}
      />
    </div>
  ),
  CodeDiffPreview: ({
    onClose,
    filename,
  }: {
    onClose?: () => void;
    filename?: string;
  }) => (
    <div data-testid="mock-diff-preview">
      <span>Diff Preview · {filename}</span>
      <button type="button" aria-label="Close diff preview" onClick={onClose}>
        Close
      </button>
    </div>
  ),
  WorkspaceFooter: () => null,
}));

vi.mock("@/components/workspace/CreateProjectDialog", () => ({
  CreateProjectDialog: ({
    open,
    onCreate,
  }: {
    open: boolean;
    onCreate: (name: string, description?: string) => Promise<void>;
  }) =>
    open ? (
      <div role="dialog" aria-label="Create Project">
        <button type="button" onClick={() => void onCreate("Project Beta", "Clean new project")}>
          Confirm Create Project Beta
        </button>
      </div>
    ) : null,
}));

vi.mock("@/components/navigation/PremiumNav", () => ({
  PremiumNav: () => null,
}));

vi.mock("@/components/ui/resizable", () => ({
  ResizablePanelGroup: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  ResizablePanel: React.forwardRef<HTMLDivElement, React.PropsWithChildren>(
    function ResizablePanelMock({ children }, ref) {
      void ref;
      return <div>{children}</div>;
    }
  ),
  ResizableHandle: () => null,
}));

vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({
    open,
    children,
  }: React.PropsWithChildren<{ open: boolean }>) =>
    open ? <div>{children}</div> : null,
  SheetContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SheetHeader: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SheetTitle: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/components/ai", () => ({
  AIAnalysisPanel: ({
    diagnosis,
    error,
    onRetry,
    onPreviewFix,
    canPreviewFix,
  }: {
    diagnosis: { problem_observed?: string } | null;
    error?: string | null;
    onRetry?: () => void;
    onPreviewFix?: () => void;
    canPreviewFix?: boolean;
  }) => (
    <section aria-label="AI Analysis">
      {diagnosis && <p role="status">{diagnosis.problem_observed}</p>}
      {canPreviewFix && (
        <button type="button" onClick={onPreviewFix}>
          Preview Fix
        </button>
      )}
      {error && (
        <div role="alert">
          <p>{error}</p>
          <button type="button" onClick={onRetry}>
            Retry Analysis
          </button>
        </div>
      )}
    </section>
  ),
  VoiceModeDialog: () => null,
}));

const project = { id: "project-1", name: "ESP32 Project" };
const uploadedFile = {
  id: "file-1",
  project_id: project.id,
  filename: "sketch.ino",
  file_type: "code",
  size_bytes: 15,
  checksum: "checksum",
  created_at: "2026-12-03T00:00:00Z",
  updated_at: "2026-12-03T00:00:00Z",
  download_url: null,
};

function sessionWithDiagnosis(problemObserved: string) {
  return {
    id: "session-1",
    project_id: project.id,
    title: "Mock analysis",
    created_at: "2026-12-03T00:00:00Z",
    updated_at: "2026-12-03T00:00:00Z",
    messages: [
      {
        role: "assistant",
        content: JSON.stringify({ problem_observed: problemObserved }),
      },
    ],
  };
}

function makeFile(name = "sketch.ino", content = "void setup() {}") {
  const file = new File([content], name, { type: "text/plain" });
  Object.defineProperty(file, "text", {
    value: vi.fn().mockResolvedValue(content),
    configurable: true,
  });
  return file;
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.current = { isLoaded: true, isSignedIn: true, userId: "user-1" };
  window.localStorage.clear();
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
  );
  mocks.getProjects.mockResolvedValue([project]);
  mocks.createProject.mockResolvedValue({ id: "project-2", name: "Project Beta" });
  mocks.deleteProject.mockResolvedValue(null);
  mocks.listFiles.mockResolvedValue([]);
  mocks.listSessions.mockResolvedValue([]);
  mocks.uploadFile.mockResolvedValue(uploadedFile);
  mocks.updateFile.mockResolvedValue(uploadedFile);
  mocks.getFileContent.mockResolvedValue({
    metadata: uploadedFile,
    content: "void setup() {}",
  });
  mocks.getVerifyCapabilities.mockResolvedValue({
    arduino_cli_found: true,
    installed_cores: ["arduino:avr", "esp32:esp32"],
    boards: [
      { board_type: "arduino-uno", supported: true, fqbn: "arduino:avr:uno", toolchain: "arduino-cli" },
      { board_type: "esp32", supported: true, fqbn: "esp32:esp32:esp32", toolchain: "arduino-cli" },
      { board_type: "stm32", supported: false, reason: "STM32 core is not installed." },
    ],
  });
  mocks.verifyProject.mockResolvedValue({
    available: true,
    supported: true,
    success: true,
    board_type: "arduino-uno",
    fqbn: "arduino:avr:uno",
    toolchain: "arduino-cli",
    compiler_output: "Verify succeeded for arduino:avr:uno",
    diagnostics: [],
    duration_ms: 420,
  });
  mocks.createSession.mockResolvedValue(sessionWithDiagnosis("Mocked timing diagnosis"));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Workspace upload and Analyze flow", () => {
  it("includes captured serial logs in AI context only when explicitly selected", async () => {
    render(<WorkspacePage />);

    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.change(screen.getByLabelText("Upload source file"), {
      target: { files: [makeFile()] },
    });
    await screen.findByRole("textbox", { name: "Monaco Editor" });

    fireEvent.change(screen.getByLabelText("Serial / UART Logs"), {
      target: { value: "physical UART: boot complete\n" },
    });
    const analyzeButton = screen.getByRole("button", { name: "Analyze editor" });
    fireEvent.click(analyzeButton);
    await waitFor(() => expect(mocks.createSession).toHaveBeenCalledOnce());
    expect(mocks.createSession.mock.calls[0][3]).toBe("");
    await screen.findByRole("status");

    fireEvent.click(screen.getByLabelText("Include serial logs in AI analysis"));
    expect((analyzeButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(analyzeButton);

    await waitFor(() =>
      expect(mocks.createSession).toHaveBeenNthCalledWith(
        2,
        project.id,
        "void setup() {}",
        "",
        "physical UART: boot complete\n",
        undefined,
        {
          selectedFileIds: [],
          selectedDocumentIds: [],
          boardType: undefined,
        }
      )
    );
  });

  it("opens the explorer, loads an uploaded .ino into the editor, and renders mocked analysis", async () => {
    render(<WorkspacePage />);

    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    const file = makeFile();
    fireEvent.change(screen.getByLabelText("Upload source file"), {
      target: { files: [file] },
    });

    const editor = await screen.findByRole("textbox", { name: "Monaco Editor" });
    await waitFor(() =>
      expect((editor as HTMLTextAreaElement).value).toBe("void setup() {}")
    );
    expect(screen.getByTestId("active-file-name").textContent).toBe("sketch.ino");
    expect(screen.getByTestId("editor-language").textContent).toBe("cpp");
    expect(
      (screen.getByRole("button", { name: "Analyze editor" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Analyze editor" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Mocked timing diagnosis"
    );
    expect(mocks.createSession).toHaveBeenCalledWith(
      project.id,
      "void setup() {}",
      "",
      "",
      undefined,
      {
        selectedFileIds: [],
        selectedDocumentIds: [],
      }
    );
  });

  it("keeps analysis retryable after a backend failure", async () => {
    mocks.createSession
      .mockRejectedValueOnce(new Error("Mock backend unavailable"))
      .mockResolvedValueOnce(sessionWithDiagnosis("Recovered mock diagnosis"));

    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.change(screen.getByLabelText("Upload source file"), {
      target: { files: [makeFile()] },
    });

    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Analyze editor" }) as HTMLButtonElement)
          .disabled
      ).toBe(false)
    );
    fireEvent.click(screen.getByRole("button", { name: "Analyze editor" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Mock backend unavailable"
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry Analysis" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Recovered mock diagnosis"
    );
    expect(mocks.createSession).toHaveBeenCalledTimes(2);
  });

  it("does not submit duplicate Analyze requests while one is pending", async () => {
    let resolveSession: ((value: ReturnType<typeof sessionWithDiagnosis>) => void) | undefined;
    mocks.createSession.mockReturnValue(
      new Promise((resolve) => {
        resolveSession = resolve;
      })
    );

    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.change(screen.getByLabelText("Upload source file"), {
      target: { files: [makeFile()] },
    });
    await waitFor(() =>
      expect(screen.getByTestId("active-file-name").textContent).toBe("sketch.ino")
    );
    const analyzeButton = screen.getByRole("button", { name: "Analyze editor" });

    fireEvent.click(analyzeButton);
    fireEvent.click(analyzeButton);

    expect(mocks.createSession).toHaveBeenCalledOnce();
    resolveSession?.(sessionWithDiagnosis("Single mocked analysis"));
    expect(await screen.findByRole("status")).not.toBeNull();
  });

  it("keeps unsaved editor contents when an uploaded file is declined", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    mocks.uploadFile.mockResolvedValueOnce(uploadedFile).mockResolvedValueOnce({
      ...uploadedFile,
      id: "file-2",
      filename: "next.ino",
    });

    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    const fileInput = screen.getByLabelText("Upload source file");
    fireEvent.change(fileInput, { target: { files: [makeFile()] } });
    const editor = await screen.findByRole("textbox", { name: "Monaco Editor" });

    fireEvent.change(editor, {
      target: { value: "void setup() { Serial.begin(9600); }" },
    });
    fireEvent.change(fileInput, {
      target: { files: [makeFile("next.ino", "void loop() {}")] },
    });

    await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(2));
    expect(confirmSpy).toHaveBeenCalledOnce();
    expect((editor as HTMLTextAreaElement).value).toBe(
      "void setup() { Serial.begin(9600); }"
    );
    expect(screen.getByTestId("active-file-name").textContent).toBe("sketch.ino");
  });

  it("rejects unsupported extensions before uploading", async () => {
    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.change(screen.getByLabelText("Upload source file"), {
      target: { files: [makeFile("firmware.exe", "invalid")] },
    });

    expect(await screen.findByText(/Unsupported file type/)).not.toBeNull();
    expect(mocks.uploadFile).not.toHaveBeenCalled();
  });

  it("reports file read and upload failures without opening an empty editor", async () => {
    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    const input = screen.getByLabelText("Upload source file");

    const unreadableFile = makeFile();
    Object.defineProperty(unreadableFile, "text", {
      value: vi.fn().mockRejectedValue(new Error("disk read failed")),
    });
    fireEvent.change(input, { target: { files: [unreadableFile] } });
    expect(await screen.findByText(/Could not read sketch\.ino/)).not.toBeNull();
    expect(mocks.uploadFile).not.toHaveBeenCalled();

    mocks.uploadFile.mockRejectedValueOnce(new Error("Mock upload failed"));
    fireEvent.change(input, { target: { files: [makeFile()] } });
    expect(await screen.findByText("Mock upload failed")).not.toBeNull();
    expect(screen.getByTestId("active-file-name").textContent).toBe("");
  });

  it("supports Preview Fix -> Close -> Reopen without altering editor contents", async () => {
    mocks.createSession.mockResolvedValueOnce({
      id: "session-preview",
      project_id: project.id,
      title: "Preview test",
      created_at: "2026-12-03T00:00:00Z",
      updated_at: "2026-12-03T00:00:00Z",
      messages: [
        {
          role: "assistant",
          content: JSON.stringify({
            problem_observed: "Missing semicolon",
            corrected_code: "void setup() { int x = 1; }",
          }),
        },
      ],
    });

    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.change(screen.getByLabelText("Upload source file"), {
      target: { files: [makeFile()] },
    });

    const editor = (await screen.findByRole("textbox", {
      name: "Monaco Editor",
    })) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe("void setup() {}"));

    fireEvent.click(screen.getByRole("button", { name: "Analyze editor" }));
    await screen.findByRole("status");

    // Open Preview Fix
    fireEvent.click(screen.getByRole("button", { name: "Preview Fix" }));
    expect(await screen.findByRole("dialog", { name: "Fix preview" })).toBeTruthy();

    // Close via Close (X) button — editor code unchanged
    fireEvent.click(screen.getByRole("button", { name: "Close diff preview" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Fix preview" })).toBeNull();
    });
    expect(editor.value).toBe("void setup() {}");

    // Reopen Preview Fix again
    fireEvent.click(screen.getByRole("button", { name: "Preview Fix" }));
    expect(await screen.findByRole("dialog", { name: "Fix preview" })).toBeTruthy();
  });

  it("saves edits in place via updateFile and restores the active file on reload", async () => {
    mocks.listFiles.mockResolvedValue([uploadedFile]);
    const savedContent = "void setup() { pinMode(13, OUTPUT); }";
    mocks.updateFile.mockResolvedValueOnce({
      ...uploadedFile,
      size_bytes: savedContent.length,
    });

    const firstRender = render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.click(await screen.findByRole("button", { name: "sketch.ino" }));

    const editor = (await screen.findByRole("textbox", {
      name: "Monaco Editor",
    })) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe("void setup() {}"));

    fireEvent.change(editor, { target: { value: savedContent } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(mocks.updateFile).toHaveBeenCalledWith(
        project.id,
        uploadedFile.id,
        savedContent,
        "sketch.ino"
      );
    });
    expect(mocks.deleteFile).not.toHaveBeenCalled();

    // Simulate reload by remounting cleanly with persisted localStorage keys
    firstRender.unmount();
    mocks.getFileContent.mockResolvedValueOnce({
      metadata: uploadedFile,
      content: savedContent,
    });

    render(<WorkspacePage />);
    const reloadedEditor = (await screen.findByRole("textbox", {
      name: "Monaco Editor",
    })) as HTMLTextAreaElement;
    await waitFor(() => expect(reloadedEditor.value).toBe(savedContent));
  });

  it("runs compiler verification and keeps unsupported boards disabled with honest reason", async () => {
    mocks.listFiles.mockResolvedValue([uploadedFile]);
    mocks.verifyProject.mockResolvedValueOnce({
      available: true,
      supported: true,
      success: false,
      board_type: "arduino-uno",
      fqbn: "arduino:avr:uno",
      toolchain: "arduino-cli",
      compiler_output: "sketch.ino:2:3: error: 'missing' was not declared",
      diagnostics: [
        {
          file: "sketch.ino",
          line: 2,
          column: 3,
          severity: "error",
          message: "'missing' was not declared",
        },
      ],
      duration_ms: 850,
    });

    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.click(await screen.findByRole("button", { name: "sketch.ino" }));

    const editor = (await screen.findByRole("textbox", {
      name: "Monaco Editor",
    })) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe("void setup() {}"));

    const verifyButton = screen.getByRole("button", { name: "Verify" }) as HTMLButtonElement;
    expect(verifyButton.disabled).toBe(true);

    // Unsupported board stays disabled and reports reason
    fireEvent.click(screen.getByRole("button", { name: "Select STM32" }));
    await waitFor(() => {
      expect(verifyButton.disabled).toBe(true);
      expect(verifyButton.title).toContain("STM32");
    });

    // Supported board enables Verify and surfaces structured compiler diagnostics
    fireEvent.click(screen.getByRole("button", { name: "Select Arduino Uno" }));
    await waitFor(() => expect(verifyButton.disabled).toBe(false));
    fireEvent.click(verifyButton);

    await waitFor(() => {
      expect(mocks.verifyProject).toHaveBeenCalledWith(project.id, {
        board_type: "arduino-uno",
        filename: "sketch.ino",
        content: "void setup() {}",
      });
    });
    expect(await screen.findByTestId("verify-summary")).toBeTruthy();
    expect(screen.getByTestId("verify-diagnostic").textContent).toContain(
      "error:sketch.ino:2:'missing' was not declared"
    );
  });

  it("isolates projects on create and switch with Save / Discard / Cancel guard", async () => {
    const projectB = { id: "project-2", name: "Project Beta" };
    const projectAFileContent = "void setup() { /* project A */ }";
    mocks.listFiles.mockImplementation(async (projectId: string) =>
      projectId === project.id ? [uploadedFile] : []
    );
    mocks.getFileContent.mockResolvedValue({
      metadata: uploadedFile,
      content: projectAFileContent,
    });
    mocks.updateFile.mockResolvedValue({
      ...uploadedFile,
      size_bytes: projectAFileContent.length + 10,
    });

    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.click(await screen.findByRole("button", { name: "sketch.ino" }));

    const editor = (await screen.findByRole("textbox", {
      name: "Monaco Editor",
    })) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe(projectAFileContent));

    // Modify Project A code without saving and run Analyze so Project A has AI state too
    fireEvent.change(editor, { target: { value: `${projectAFileContent}\n// dirty` } });
    fireEvent.click(screen.getByRole("button", { name: "Analyze editor" }));
    await screen.findByRole("status");

    // Attempt New Project with unsaved changes -> prompts Cancel / Discard / Save
    fireEvent.click(screen.getByRole("button", { name: "New Project" }));
    expect(await screen.findByRole("dialog", { name: "Unsaved Changes" })).toBeTruthy();

    // Cancel keeps Project A and edits untouched
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(editor.value).toBe(`${projectAFileContent}\n// dirty`);
    expect(screen.getByTestId("active-project-name").textContent).toBe(project.name);

    // Trigger New Project again and Discard -> create Project Beta -> starts empty with zero leakage
    fireEvent.click(screen.getByRole("button", { name: "New Project" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm Create Project Beta" }));

    await waitFor(() => {
      expect(screen.getByTestId("active-project-name").textContent).toBe(projectB.name);
      expect(editor.value).toBe("");
      expect(screen.getByTestId("active-file-name").textContent).toBe("");
      expect(screen.queryByRole("status")).toBeNull();
    });

    // Switch back to Project A -> restores only Project A's code cleanly
    fireEvent.click(screen.getByRole("button", { name: `Switch ${project.name}` }));
    await waitFor(() => {
      expect(screen.getByTestId("active-project-name").textContent).toBe(project.name);
      expect(editor.value).toBe(projectAFileContent);
    });
  });

  it("supports Save As to new EmbedIQ file without overwriting and Download to computer", async () => {
    mocks.listFiles.mockResolvedValue([uploadedFile]);
    const copyFileMeta = {
      ...uploadedFile,
      id: "file-copy-2",
      filename: "sketch_copy.ino",
    };
    mocks.uploadFile.mockResolvedValueOnce(copyFileMeta);

    const createObjectUrlMock = vi.fn().mockReturnValue("blob:mock-download");
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectUrlMock,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectUrlMock,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.click(await screen.findByRole("button", { name: "sketch.ino" }));

    const editor = (await screen.findByRole("textbox", {
      name: "Monaco Editor",
    })) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe("void setup() {}"));

    // Save As -> create a new file in the active EmbedIQ project
    fireEvent.click(screen.getByRole("button", { name: "Save As" }));
    const filenameInput = await screen.findByLabelText("Filename");
    fireEvent.change(filenameInput, { target: { value: "sketch_copy.ino" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Copy" }));

    await waitFor(() => {
      expect(mocks.uploadFile).toHaveBeenCalledOnce();
      expect(screen.getByText(/Saved to EmbedIQ → ESP32 Project \/ sketch_copy\.ino/)).toBeTruthy();
    });

    // Download -> triggers distinct local computer download toast
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(await screen.findByText(/Downloaded sketch_copy\.ino to computer/)).toBeTruthy();
  });

  it("deletes a project after explicit confirmation and clears active workspace state", async () => {
    mocks.listFiles.mockResolvedValue([uploadedFile]);

    render(<WorkspacePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open file explorer" }));
    fireEvent.click(await screen.findByRole("button", { name: "sketch.ino" }));

    const editor = (await screen.findByRole("textbox", {
      name: "Monaco Editor",
    })) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe("void setup() {}"));

    fireEvent.click(screen.getByRole("button", { name: "Delete Active Project" }));
    expect(await screen.findByText(/will permanently remove its uploaded firmware files/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete Project" }));

    await waitFor(() => {
      expect(mocks.deleteProject).toHaveBeenCalledWith(project.id);
      expect(screen.getByText("No Project Selected")).toBeTruthy();
    });
    expect(window.localStorage.getItem("embediq.activeProjectId")).toBeNull();
    expect(window.localStorage.getItem(`embediq.activeFileId.${project.id}`)).toBeNull();
  });
});

describe("Manual editing without an uploaded file", () => {
  it("enables Analyze for code typed or pasted into an untitled editor", async () => {
    render(<WorkspacePage />);
    const editor = await screen.findByRole("textbox", { name: "Monaco Editor" });
    const analyzeButton = screen.getByRole("button", { name: "Analyze editor" });
    expect((analyzeButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(editor, { target: { value: "void setup() { Serial.begin(9600); }" } });

    expect((editor as HTMLTextAreaElement).value).toBe("void setup() { Serial.begin(9600); }");
    expect((analyzeButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(analyzeButton);
    await waitFor(() => expect(mocks.createSession).toHaveBeenCalledOnce());
    expect(mocks.createSession.mock.calls[0][1]).toBe("void setup() { Serial.begin(9600); }");
    expect(mocks.uploadFile).not.toHaveBeenCalled();
  });

  it("asks before replacing an unsaved untitled draft with an opened file", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<WorkspacePage />);
    const editor = await screen.findByRole("textbox", { name: "Monaco Editor" });
    fireEvent.change(editor, { target: { value: "int draft = 1;" } });

    fireEvent.click(screen.getByRole("button", { name: "Open file explorer" }));
    fireEvent.change(screen.getByLabelText("Upload source file"), {
      target: { files: [makeFile()] },
    });

    await waitFor(() => expect(confirmSpy).toHaveBeenCalled());
    expect((screen.getByRole("textbox", { name: "Monaco Editor" }) as HTMLTextAreaElement).value).toBe(
      "int draft = 1;"
    );
  });
});

describe("Direct /workspace refresh", () => {
  it("waits for Clerk before requesting projects, then restores the active project and file", async () => {
    authState.current = { isLoaded: false, isSignedIn: undefined, userId: null };
    window.localStorage.setItem("embediq.activeProjectId", project.id);
    window.localStorage.setItem(`embediq.activeFileId.${project.id}`, uploadedFile.id);
    mocks.listFiles.mockResolvedValue([uploadedFile]);

    const view = render(<WorkspacePage />);
    expect(await screen.findByText("Loading your workspace…")).toBeTruthy();
    expect(mocks.getProjects).not.toHaveBeenCalled();
    expect(screen.queryByText("No Project Selected")).toBeNull();

    authState.current = { isLoaded: true, isSignedIn: true, userId: "user-1" };
    view.rerender(<WorkspacePage />);

    await waitFor(() => expect(mocks.getProjects).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.getByTestId("active-project-name").textContent).toBe(project.name)
    );
    await waitFor(() =>
      expect((screen.getByRole("textbox", { name: "Monaco Editor" }) as HTMLTextAreaElement).value).toBe(
        "void setup() {}"
      )
    );
    expect(mocks.getFileContent).toHaveBeenCalledWith(project.id, uploadedFile.id);
  });

  it("retries a temporary auth/network failure instead of showing an empty account", async () => {
    mocks.getProjects
      .mockRejectedValueOnce(Object.assign(new Error("Your session is still loading."), {
        status: 401,
        code: "AUTH_NOT_READY",
        retryable: true,
      }))
      .mockResolvedValueOnce([project]);

    render(<WorkspacePage />);

    expect(screen.queryByText("No Project Selected")).toBeNull();
    await waitFor(() => expect(mocks.getProjects).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await waitFor(() =>
      expect(screen.getByTestId("active-project-name").textContent).toBe(project.name)
    );
  });

  it("shows a retryable error, not an empty account, when projects cannot be loaded", async () => {
    mocks.getProjects
      .mockRejectedValueOnce(Object.assign(new Error("Forbidden"), { status: 403 }))
      .mockResolvedValueOnce([project]);

    render(<WorkspacePage />);

    expect(await screen.findByText("Couldn't load your projects")).toBeTruthy();
    expect(screen.queryByText("No Project Selected")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.getByTestId("active-project-name").textContent).toBe(project.name)
    );
  });

  it("does not show the previous account's projects after a different user signs in", async () => {
    const view = render(<WorkspacePage />);
    await waitFor(() =>
      expect(screen.getByTestId("active-project-name").textContent).toBe(project.name)
    );

    authState.current = { isLoaded: true, isSignedIn: false, userId: null };
    view.rerender(<WorkspacePage />);
    mocks.getProjects.mockResolvedValueOnce([]);
    authState.current = { isLoaded: true, isSignedIn: true, userId: "user-2" };
    view.rerender(<WorkspacePage />);

    await waitFor(() => expect(mocks.getProjects).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText("No Project Selected")).toBeTruthy());
    expect(screen.getByTestId("active-project-name").textContent).toBe("");
  });
});
