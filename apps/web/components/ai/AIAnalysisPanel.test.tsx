import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AIAnalysisPanel } from "./AIAnalysisPanel";

vi.mock("./AIActivityVisualizer", () => ({
  AIActivityVisualizer: () => <div data-testid="ai-activity" />,
}));

describe("AIAnalysisPanel error state", () => {
  it("shows a safe actionable error and keeps retry available", () => {
    const onRetry = vi.fn();
    render(
      <AIAnalysisPanel
        diagnosis={null}
        isAnalyzing={false}
        error="Gemini model unavailable. Verify the model name and API access."
        onRetry={onRetry}
      />
    );

    expect(screen.getByText("Analysis Failed")).toBeTruthy();
    expect(
      screen.getByText(
        "Gemini model unavailable. Verify the model name and API access."
      )
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry Analysis" })).toBeTruthy();
  });
});
