import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CodeWorkspace } from "./CodeWorkspace";

vi.mock("@/components/CodeEditor", () => ({
  CodeEditor: ({ language }: { language: string }) => (
    <div data-testid="code-editor" data-language={language} />
  ),
}));

describe("CodeWorkspace", () => {
  it("shows file tabs and keeps fix actions out of the editor", () => {
    render(
      <CodeWorkspace
        value="void setup() {}"
        onChange={vi.fn()}
        activeFileName="main.ino"
        openFiles={[
          { id: "1", filename: "main.ino" },
          { id: "2", filename: "utils.h" },
        ]}
        selectedFileId="1"
        onSelectOpenFile={vi.fn()}
        language="cpp"
      />
    );

    expect(screen.getByRole("tab", { name: /main.ino/ }).getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(screen.getByRole("tab", { name: "utils.h" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apply Fix" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Preview Fix" })).toBeNull();
    expect(screen.getByTestId("code-editor").getAttribute("data-language")).toBe("cpp");
  });
});
