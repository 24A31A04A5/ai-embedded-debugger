import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import WorkspacePage from "@/app/workspace/page";

const mocks = vi.hoisted(() => ({
  getProjects: vi.fn(),
  listFiles: vi.fn(),
  listSessions: vi.fn(),
  uploadFile: vi.fn(),
  getFileContent: vi.fn(),
  createSession: vi.fn(),
  deleteFile: vi.fn(),
  getSession: vi.fn(),
  getFeedback: vi.fn(),
  deleteSession: vi.fn(),
  submitFeedback: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
  useApiClient: () => mocks,
}));

vi.mock("@/components/workspace", () => ({
  WorkspaceHeader: ({
    canAnalyze,
    onAnalyze,
    onToggleMobileSidebar,
  }: {
    canAnalyze: boolean;
    onAnalyze: () => void;
    onToggleMobileSidebar: () => void;
  }) => (
    <header>
      <button type="button" onClick={onToggleMobileSidebar}>
        Open file explorer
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
    serialLogs,
    onSerialChange,
    includeSerialLogsInAnalysis,
    onIncludeSerialLogsInAnalysisChange,
  }: {
    serialLogs: string;
    onSerialChange: (value: string) => void;
    includeSerialLogsInAnalysis: boolean;
    onIncludeSerialLogsInAnalysisChange: (include: boolean) => void;
  }) => (
    <div>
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
  CodeDiffPreview: () => null,
  WorkspaceFooter: () => null,
}));

vi.mock("@/components/workspace/CreateProjectDialog", () => ({
  CreateProjectDialog: () => null,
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
  }: {
    diagnosis: { problem_observed?: string } | null;
    error?: string | null;
    onRetry?: () => void;
  }) => (
    <section aria-label="AI Analysis">
      {diagnosis && <p role="status">{diagnosis.problem_observed}</p>}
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
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
  );
  mocks.getProjects.mockResolvedValue([project]);
  mocks.listFiles.mockResolvedValue([]);
  mocks.listSessions.mockResolvedValue([]);
  mocks.uploadFile.mockResolvedValue(uploadedFile);
  mocks.getFileContent.mockResolvedValue({
    metadata: uploadedFile,
    content: "void setup() {}",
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
});
