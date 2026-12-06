import React, { StrictMode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CodeWorkspace } from "./CodeWorkspace";

vi.mock("@/components/CodeEditor", () => ({
  CodeEditor: ({ language }: { language: string }) => (
    <div data-testid="code-editor" data-language={language} />
  ),
}));

vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: React.PropsWithChildren) => <>{children}</>,
  TooltipTrigger: ({ children }: React.PropsWithChildren) => <>{children}</>,
  TooltipContent: () => null,
}));

describe("CodeWorkspace menus", () => {
  it("opens, closes, and runs File, Edit, View, and Tools menu actions in Strict Mode", async () => {
    const onExportPatch = vi.fn();
    const onUndo = vi.fn();
    const onToggleDiagnostics = vi.fn();
    const onAnalyze = vi.fn();
    const onPreviewFix = vi.fn();
    const onApplyFix = vi.fn();
    const onOpenFiles = vi.fn();

    render(
      <StrictMode>
        <CodeWorkspace
          value="void setup() {}"
          onChange={vi.fn()}
          canExportPatch
          canUndo
          canAnalyze
          canPreviewFix
          canApplyFix
          onExportPatch={onExportPatch}
          onUndo={onUndo}
          onToggleDiagnostics={onToggleDiagnostics}
          onAnalyze={onAnalyze}
          onPreviewFix={onPreviewFix}
          onApplyFix={onApplyFix}
          onOpenFiles={onOpenFiles}
        />
      </StrictMode>
    );

    const openMenu = (label: string) =>
      fireEvent.keyDown(screen.getByRole("menuitem", { name: label }), {
        key: "ArrowDown",
      });

    openMenu("File");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Open file explorer" }));
    expect(onOpenFiles).toHaveBeenCalledOnce();

    openMenu("File");
    expect(await screen.findByRole("menuitem", { name: "Export patch" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Export patch" }), {
      key: "Escape",
    });
    await waitFor(() =>
      expect(screen.queryByRole("menuitem", { name: "Export patch" })).toBeNull()
    );

    openMenu("File");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Export patch" }));
    expect(onExportPatch).toHaveBeenCalledOnce();

    openMenu("Edit");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledOnce();

    openMenu("View");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Toggle diagnostics" }));
    expect(onToggleDiagnostics).toHaveBeenCalledOnce();

    openMenu("Tools");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Analyze with AI" }));
    expect(onAnalyze).toHaveBeenCalledOnce();

    openMenu("Tools");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Preview fix" }));
    expect(onPreviewFix).toHaveBeenCalledOnce();

    openMenu("Tools");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Apply fix" }));
    expect(onApplyFix).toHaveBeenCalledOnce();
  });

  it("uses the supplied language mode for the active file", () => {
    render(
      <CodeWorkspace
        value="void setup() {}"
        onChange={vi.fn()}
        activeFileName="sketch.ino"
        language="cpp"
      />
    );

    expect(screen.getByTestId("code-editor").getAttribute("data-language")).toBe("cpp");
  });
});
