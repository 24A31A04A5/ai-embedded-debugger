import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface MockMonacoEditorProps {
  value?: string;
  language?: string;
  theme?: string;
  onMount?: (editor: { getValue: () => string; setValue: () => void }) => void;
}

// Mock Monaco Editor from @monaco-editor/react - must provide default export
vi.mock("@monaco-editor/react", () => ({
  default: function MonacoEditor({
    value,
    language,
    theme,
    onMount,
  }: MockMonacoEditorProps) {
    React.useEffect(() => {
      if (onMount && typeof onMount === "function") {
        onMount({ getValue: () => value || "", setValue: () => {} });
      }
    }, [onMount, value]);

    return (
      <div
        data-testid="monaco-editor-react"
        data-language={language}
        data-theme={theme}
        data-value={value || ""}
      >
        <pre>{value || ""}</pre>
      </div>
    );
  },
}));

// Mock diff utilities
vi.mock("@/lib/diff-utils", () => ({
  generateUnifiedDiff: vi.fn().mockReturnValue({
    filename: "sketch.ino",
    originalFilename: "sketch.ino",
    modifiedFilename: "sketch.ino",
    hunks: [],
    generatedAt: "2024-01-01T00:00:00.000Z",
  }),
  downloadPatch: vi.fn(),
}));

// Mock hash utilities
vi.mock("@/lib/hash-utils", () => ({
  computeSimpleHash: vi.fn().mockImplementation((s: string) => Math.abs(s.length).toString(16)),
}));

// Mock next-themes
vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", theme: "light", setTheme: vi.fn() }),
}));

// Mock lucide-react icons
vi.mock("lucide-react", () => ({
  Wrench: () => <svg data-testid="wrench-icon" />,
  RotateCcw: () => <svg data-testid="rotate-icon" />,
  History: () => <svg data-testid="history-icon" />,
  Download: () => <svg data-testid="download-icon" />,
  X: () => <svg data-testid="x-icon" />,
  CheckCircle2: () => <svg data-testid="check-icon" />,
  AlertTriangle: () => <svg data-testid="alert-icon" />,
  FileWarning: () => <svg data-testid="file-warning-icon" />,
}));

// Import after mocks
import { CodeDiffPreview } from "./CodeDiffPreview";

// Mock IntersectionObserver for next-themes
class MockIntersectionObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
(
  globalThis as unknown as {
    IntersectionObserver: typeof MockIntersectionObserver;
  }
).IntersectionObserver = MockIntersectionObserver;

// Mock crypto for hash utilities
if (!globalThis.crypto) {
  Object.defineProperty(globalThis, "crypto", {
    writable: true,
    value: {
      subtle: {
        digest: vi.fn().mockImplementation(async () => new ArrayBuffer(0)),
      },
    },
  });
}

describe("CodeDiffPreview", () => {
  const originalCode = "void setup() {}\nvoid loop() {}";
  const suggestedCode = "void setup() { pinMode(2, OUTPUT); }\nvoid loop() {}";
  const filename = "sketch.ino";

  const defaultProps = {
    originalCode,
    suggestedCode,
    filename,
    language: "cpp" as const,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // Set window.innerWidth for desktop tests
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1024,
    });

    // Mock navigator.clipboard
    Object.defineProperty(navigator, "clipboard", {
      writable: true,
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
        readText: vi.fn().mockResolvedValue(""),
      },
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("Apply Fix", () => {
    it("renders Apply Fix button and calls onApplyFix when clicked", async () => {
      const onApplyFix = vi.fn();

      render(<CodeDiffPreview {...defaultProps} onApplyFix={onApplyFix} />);

      const applyButton = await screen.findByRole("button", { name: "Apply Fix" });
      expect(applyButton).toBeTruthy();
      expect(applyButton).not.toBeDisabled();

      fireEvent.click(applyButton);

      expect(onApplyFix).toHaveBeenCalledOnce();
      expect(onApplyFix).toHaveBeenCalledWith(suggestedCode);
    });

    it("does not show Apply Fix button when onApplyFix prop is missing", async () => {
      render(<CodeDiffPreview {...defaultProps} />);

      await waitFor(() => {
        const applyButton = screen.queryByRole("button", { name: "Apply Fix" });
        expect(applyButton).toBeNull();
      });
    });

    it("shows no Apply Fix button when fix is already applied", async () => {
      const onApplyFix = vi.fn();

      render(<CodeDiffPreview {...defaultProps} onApplyFix={onApplyFix} fixApplied={true} />);

      // When fixApplied is true, Apply Fix button should not be shown
      await waitFor(() => {
        const applyButton = screen.queryByRole("button", { name: "Apply Fix" });
        expect(applyButton).toBeNull();
      });
    });

    it("shows Undo button after fix is applied", async () => {
      const onUndoFix = vi.fn();
      const onApplyFix = vi.fn();

      render(
        <CodeDiffPreview
          {...defaultProps}
          onApplyFix={onApplyFix}
          onUndoFix={onUndoFix}
          fixApplied={true}
        />
      );

      const undoButton = await screen.findByRole("button", { name: "Undo" });
      expect(undoButton).toBeTruthy();

      fireEvent.click(undoButton);

      expect(onUndoFix).toHaveBeenCalledOnce();
      expect(onUndoFix).toHaveBeenCalledWith(originalCode);
    });
  });

  describe("Preview Fix", () => {
    it("exposes Apply handler via onApplyHandlerReady callback", async () => {
      const onApplyHandlerReady = vi.fn();

      render(<CodeDiffPreview {...defaultProps} onApplyHandlerReady={onApplyHandlerReady} />);

      await waitFor(() => {
        expect(onApplyHandlerReady).toHaveBeenCalledTimes(1);
      });

      // The first call should have a function (the handleApplyFix callback)
      const firstCallArg = onApplyHandlerReady.mock.calls[0][0];
      expect(typeof firstCallArg).toBe("function");

      // Cleanup should be called on unmount with null
      const cleanupFn = onApplyHandlerReady.mock.calls[0][0];
      cleanupFn(); // Simulate cleanup - this should be called by the effect on unmount
    });

    it("shows diff toggle button for snippet mode", async () => {
      const onApplyFix = vi.fn();

      render(<CodeDiffPreview {...defaultProps} onApplyFix={onApplyFix} isFullFileReplacement={false} />);

      // Should show snippet indicator
      const snippetBadge = await screen.findByText("snippet");
      expect(snippetBadge).toBeTruthy();
    });
  });

  describe("Cancel", () => {
    it("shows Cancel button in StaleWarningDialog when content is stale", async () => {
      const onApplyFix = vi.fn();
      const staleHash = "different-hash";

      render(
        <CodeDiffPreview
          {...defaultProps}
          onApplyFix={onApplyFix}
          suggestedCodeHash={staleHash}
          currentCode="modified code after suggestion"
        />
      );

      // Clicking Apply Fix should show stale warning
      const applyButton = await screen.findByRole("button", { name: "Apply Fix" });
      fireEvent.click(applyButton);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
      });
    });
  });

  describe("Apply Anyway", () => {
    it("shows Apply Anyway button in SafetyValidationDialog for unsafe fixes", async () => {
      const onApplyFix = vi.fn();

      // Create code that will trigger a warning (no context markers, short snippet)
      // This will warn because it lacks context markers like void/setup/loop and is a short snippet
      const unsafeCode = "placeholder";

      render(<CodeDiffPreview {...defaultProps} suggestedCode={unsafeCode} onApplyFix={onApplyFix} />);

      const applyButton = await screen.findByRole("button", { name: "Apply Fix" });

      // Use fireEvent directly - actAsync wrapper causes issues with React 19 batching in JSDOM
      fireEvent.click(applyButton);

      // Wait for validation dialog to appear
      await waitFor(() => {
        expect(screen.getByText(/Safety Check/i)).toBeTruthy();
      });

      expect(screen.getByRole("button", { name: "Apply Anyway" })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Apply Anyway" }));

      expect(onApplyFix).toHaveBeenCalledWith(unsafeCode);
    });

    it("shows Close button in SafetyValidationDialog for blocking issues", async () => {
      const onApplyFix = vi.fn();
      const emptyCode = "";

      render(<CodeDiffPreview {...defaultProps} suggestedCode={emptyCode} onApplyFix={onApplyFix} />);

      const applyButton = await screen.findByRole("button", { name: "Apply Fix" });
      fireEvent.click(applyButton);

      // Should show Close button in validation dialog (blocking issue)
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
      });
    });
  });

  describe("Escape / Close", () => {
    it("shows Close button in SafetyValidationDialog for blocking issues", async () => {
      const onApplyFix = vi.fn();
      const emptyCode = "";

      render(<CodeDiffPreview {...defaultProps} suggestedCode={emptyCode} onApplyFix={onApplyFix} />);

      const applyButton = await screen.findByRole("button", { name: "Apply Fix" });
      fireEvent.click(applyButton);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
      });
    });

    it("shows Cancel button in SafetyValidationDialog for warnings", async () => {
      const onApplyFix = vi.fn();

      // Short snippet that triggers warning (no context markers, short)
      const shortCode = "placeholder";

      render(<CodeDiffPreview {...defaultProps} suggestedCode={shortCode} onApplyFix={onApplyFix} />);

      const applyButton = await screen.findByRole("button", { name: "Apply Fix" });
      fireEvent.click(applyButton);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
      });
    });
  });

  describe("Export Patch", () => {
    it("calls onExportPatch when Export Patch button is clicked", async () => {
      const onExportPatch = vi.fn();
      const { generateUnifiedDiff, downloadPatch } = await import("@/lib/diff-utils");

      render(<CodeDiffPreview {...defaultProps} onExportPatch={onExportPatch} />);

      const exportButton = await screen.findByRole("button", { name: "Export Patch" });
      fireEvent.click(exportButton);

      expect(generateUnifiedDiff).toHaveBeenCalledWith(originalCode, suggestedCode, filename);
      expect(downloadPatch).toHaveBeenCalled();
      expect(onExportPatch).toHaveBeenCalledOnce();
    });

    it("does not show Export Patch button when onExportPatch is missing", async () => {
      render(<CodeDiffPreview {...defaultProps} />);

      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "Export Patch" })).toBeNull();
      });
    });
  });

  describe("Undo/Redo", () => {
    it("shows Redo button when canRedo is true after undo", async () => {
      const onRedoFix = vi.fn();
      const onUndoFix = vi.fn();

      render(
        <CodeDiffPreview
          {...defaultProps}
          onUndoFix={onUndoFix}
          onRedoFix={onRedoFix}
          fixApplied={true}
          canUndo={true}
          canRedo={true}
        />
      );

      // When fixApplied is true and onUndoFix is provided, Undo button appears
      const undoButton = await screen.findByRole("button", { name: "Undo" });
      fireEvent.click(undoButton);

      expect(onUndoFix).toHaveBeenCalledOnce();

      // After undo, Redo button should appear when canRedo is true
      // The Redo button has title "Redo (Ctrl+Y)" so we query by title
      const redoButton = screen.getByRole("button", { name: "Redo (Ctrl+Y)" });
      fireEvent.click(redoButton);

      expect(onRedoFix).toHaveBeenCalledOnce();
    });
  });

  describe("Mobile responsiveness", () => {
    it("shows inline Apply Fix button in mobile layout", async () => {
      // Set window.innerWidth for mobile test
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 480,
      });

      const onApplyFix = vi.fn();

      render(<CodeDiffPreview {...defaultProps} onApplyFix={onApplyFix} />);

      // In mobile view, should still have Apply Fix button
      const applyButton = await screen.findByRole("button", { name: "Apply Fix" });
      expect(applyButton).toBeTruthy();
    });
  });

  describe("Safety validation", () => {
    it("blocks empty fix with error message", async () => {
      const onApplyFix = vi.fn();
      const emptyCode = "";

      render(<CodeDiffPreview {...defaultProps} suggestedCode={emptyCode} onApplyFix={onApplyFix} />);

      const applyButton = await screen.findByRole("button", { name: "Apply Fix" });
      fireEvent.click(applyButton);

      // Should show Close button in validation dialog (blocking issue)
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
      });
    });

    it("blocks placeholder code with warning, allows Apply Anyway", async () => {
      const onApplyFix = vi.fn();

      // Create code that will trigger a warning (no context markers, short snippet)
      const unsafeCode = "placeholder";

      render(<CodeDiffPreview {...defaultProps} suggestedCode={unsafeCode} onApplyFix={onApplyFix} />);

      const applyButton = await screen.findByRole("button", { name: "Apply Fix" });
      fireEvent.click(applyButton);

      // Should show validation dialog
      await waitFor(() => {
        expect(screen.getByText(/Safety Check/i)).toBeTruthy();
      });

      expect(screen.getByRole("button", { name: "Apply Anyway" })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Apply Anyway" }));

      expect(onApplyFix).toHaveBeenCalledWith(unsafeCode);
    });
  });

  describe("onApplyHandlerReady cleanup", () => {
    it("properly cleans up onApplyHandlerReady callback on unmount", async () => {
      const onApplyHandlerReady = vi.fn();

      const { unmount } = render(
        <CodeDiffPreview {...defaultProps} onApplyHandlerReady={onApplyHandlerReady} />
      );

      await waitFor(() => {
        expect(onApplyHandlerReady).toHaveBeenCalledTimes(1);
      });

      // Unmount should call cleanup with null
      unmount();

      // Verify cleanup was called with null
      expect(onApplyHandlerReady).toHaveBeenLastCalledWith(null);
    });
  });

  describe("Stale warning, Safety Check, and Preview Fix modal regressions", () => {
    it("does not trigger stale warning for unchanged code (including CRLF vs LF line endings)", async () => {
      const onApplyFix = vi.fn();
      const lfCode = "void setup() {}\nvoid loop() {}";
      const crlfCode = "void setup() {}\r\nvoid loop() {}";
      const analyzedHash = Math.abs(lfCode.length).toString(16);

      render(
        <CodeDiffPreview
          {...defaultProps}
          originalCode={lfCode}
          currentCode={crlfCode}
          suggestedCodeHash={analyzedHash}
          onApplyFix={onApplyFix}
        />
      );

      // Should NOT auto-open stale warning on Preview open
      expect(screen.queryByText("Code Has Changed")).toBeNull();

      // Apply Fix should proceed directly without stale warning
      fireEvent.click(await screen.findByRole("button", { name: "Apply Fix" }));
      expect(screen.queryByText("Code Has Changed")).toBeNull();
      expect(onApplyFix).toHaveBeenCalledOnce();
      expect(onApplyFix).toHaveBeenCalledWith(suggestedCode);
    });

    it("triggers stale warning when code changed, and Cancel closes it without applying", async () => {
      const onApplyFix = vi.fn();
      const analyzedHash = Math.abs(originalCode.length).toString(16);

      render(
        <CodeDiffPreview
          {...defaultProps}
          currentCode="void setup() { /* modified by user */ }"
          suggestedCodeHash={analyzedHash}
          onApplyFix={onApplyFix}
        />
      );

      // Does not open prematurely before user attempts Apply
      expect(screen.queryByText("Code Has Changed")).toBeNull();

      fireEvent.click(await screen.findByRole("button", { name: "Apply Fix" }));
      expect(await screen.findByText("Code Has Changed")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => {
        expect(screen.queryByText("Code Has Changed")).toBeNull();
      });
      expect(onApplyFix).not.toHaveBeenCalled();
    });

    it("Warning -> Apply Anyway runs safety validation before applying, and blocks empty unsafe fixes", async () => {
      const onApplyFix = vi.fn();
      const analyzedHash = Math.abs(originalCode.length).toString(16);

      // 1. Safe fix after stale confirmation applies cleanly
      const { unmount } = render(
        <CodeDiffPreview
          {...defaultProps}
          currentCode="void setup() { /* modified */ }"
          suggestedCodeHash={analyzedHash}
          onApplyFix={onApplyFix}
        />
      );

      fireEvent.click(await screen.findByRole("button", { name: "Apply Fix" }));
      expect(await screen.findByText("Code Has Changed")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Apply Anyway" }));
      await waitFor(() => {
        expect(screen.queryByText("Code Has Changed")).toBeNull();
      });
      expect(onApplyFix).toHaveBeenCalledOnce();
      expect(onApplyFix).toHaveBeenCalledWith(suggestedCode);
      unmount();

      // 2. Genuinely unsafe empty fix remains blocked by Safety Check after Apply Anyway
      const blockedApply = vi.fn();
      render(
        <CodeDiffPreview
          {...defaultProps}
          suggestedCode="   "
          currentCode="void setup() { /* modified */ }"
          suggestedCodeHash={analyzedHash}
          onApplyFix={blockedApply}
        />
      );

      fireEvent.click(await screen.findByRole("button", { name: "Apply Fix" }));
      expect(await screen.findByText("Code Has Changed")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Apply Anyway" }));

      expect(await screen.findByText("Safety Check")).toBeTruthy();
      expect(screen.getByText("Proposed fix is empty")).toBeTruthy();
      expect(blockedApply).not.toHaveBeenCalled();
    });

    it("renders visible Close (X) button on desktop and closes topmost modal on Escape", async () => {
      const onClose = vi.fn();
      const onApplyFix = vi.fn();
      const analyzedHash = Math.abs(originalCode.length).toString(16);

      render(
        <CodeDiffPreview
          {...defaultProps}
          suggestedCode="placeholder"
          currentCode="void setup() { /* modified */ }"
          suggestedCodeHash={analyzedHash}
          onApplyFix={onApplyFix}
          onClose={onClose}
        />
      );

      const closeButton = await screen.findByRole("button", { name: "Close diff preview" });
      expect(closeButton).toBeTruthy();

      // Open StaleWarningDialog -> Apply Anyway -> opens SafetyValidationDialog
      fireEvent.click(await screen.findByRole("button", { name: "Apply Fix" }));
      expect(await screen.findByText("Code Has Changed")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Apply Anyway" }));
      expect(await screen.findByText("Safety Check")).toBeTruthy();

      // First Escape closes Safety Check (does NOT close Preview yet)
      fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByText("Safety Check")).toBeNull();
      });
      expect(onClose).not.toHaveBeenCalled();

      // Open StaleWarningDialog again, Escape closes it without closing Preview
      fireEvent.click(screen.getByRole("button", { name: "Apply Fix" }));
      expect(await screen.findByText("Code Has Changed")).toBeTruthy();
      fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByText("Code Has Changed")).toBeNull();
      });
      expect(onClose).not.toHaveBeenCalled();

      // Escape with no nested alertdialog closes the Preview Fix modal
      fireEvent.keyDown(window, { key: "Escape" });
      expect(onClose).toHaveBeenCalledOnce();
    });
  });
});