import React from "react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CodeEditor } from "@/components/CodeEditor";

const authState = vi.hoisted(() => ({ isLoaded: false }));

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ isLoaded: authState.isLoaded }),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "dark" }),
}));

vi.mock("@monaco-editor/react", () => ({
  default: ({ value }: { value: string }) => <div data-testid="monaco">{value}</div>,
}));

describe("CodeEditor Monaco/Clerk load order", () => {
  beforeEach(() => {
    authState.isLoaded = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not mount Monaco (and its AMD loader) until Clerk has loaded", () => {
    const view = render(<CodeEditor value="int x;" onChange={() => {}} />);
    expect(screen.queryByTestId("monaco")).toBeNull();
    expect(screen.getByText("int x;")).toBeTruthy();

    authState.isLoaded = true;
    view.rerender(<CodeEditor value="int x;" onChange={() => {}} />);
    expect(screen.getByTestId("monaco")).toBeTruthy();
  });

  it("still mounts the editor if Clerk never loads", () => {
    vi.useFakeTimers();
    render(<CodeEditor value="" onChange={() => {}} />);
    expect(screen.queryByTestId("monaco")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(screen.getByTestId("monaco")).toBeTruthy();
  });
});
