import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ProjectFilesPanel } from "./ProjectFilesPanel";

vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: React.PropsWithChildren) => <>{children}</>,
  TooltipContent: () => null,
  TooltipTrigger: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

vi.mock("@/components/ui/context-menu", () => ({
  ContextMenu: ({ children }: React.PropsWithChildren) => <>{children}</>,
  ContextMenuContent: ({ children }: React.PropsWithChildren) => <>{children}</>,
  ContextMenuItem: ({ children }: React.PropsWithChildren) => <>{children}</>,
  ContextMenuSeparator: () => null,
  ContextMenuTrigger: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

vi.mock("@/components/ui/hover-card", () => ({
  HoverCard: ({ children }: React.PropsWithChildren) => <>{children}</>,
  HoverCardContent: ({ children }: React.PropsWithChildren) => <>{children}</>,
  HoverCardTrigger: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

vi.mock("@/components/ui/input-group", () => ({
  InputGroup: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  InputGroupAddon: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/components/ui/marker", () => ({
  Marker: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  MarkerContent: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
  MarkerIcon: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
}));

function renderPanel(onUpload = vi.fn()) {
  const props = {
    files: [],
    selectedFileId: null,
    isUploading: false,
    onUpload,
    onSelectFile: vi.fn(),
    onDeleteFile: vi.fn(),
    sessions: [],
    activeSessionId: null,
    onSelectSession: vi.fn(),
    onDeleteSession: vi.fn(),
  };
  return { ...render(<ProjectFilesPanel {...props} />), onUpload };
}

describe("ProjectFilesPanel upload", () => {
  it("opens the native picker and accepts the supported source and log extensions", () => {
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click");
    const { container } = renderPanel();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');

    expect(input?.accept).toContain(".ino");
    expect(input?.accept).toContain(".py");
    expect(input?.accept).toContain(".log");

    fireEvent.click(screen.getByRole("button", { name: "Upload source file" }));

    expect(clickSpy).toHaveBeenCalledOnce();
    clickSpy.mockRestore();
  });

  it("forwards a selected file and permits selecting the same file again", () => {
    const { container, onUpload } = renderPanel();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    const file = new File(["print('ok')"], "main.py", { type: "text/x-python" });

    expect(input).not.toBeNull();
    fireEvent.change(input as HTMLInputElement, { target: { files: [file] } });
    expect(onUpload).toHaveBeenCalledWith(file);
    expect((input as HTMLInputElement).value).toBe("");

    fireEvent.change(input as HTMLInputElement, { target: { files: [file] } });
    expect(onUpload).toHaveBeenCalledTimes(2);
  });
});
