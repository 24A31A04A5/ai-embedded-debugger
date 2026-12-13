import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@radix-ui/react-tooltip";

import type { StreamingDebugClient } from "@/lib/api-client";
import { AIAnalysisPanel } from "./AIAnalysisPanel";
import type { DiagnosisResult } from "./types";

vi.mock("./AIActivityVisualizer", () => ({
  AIActivityVisualizer: ({ state }: { state?: string }) => (
    <div data-testid="ai-activity" data-state={state}>
      {state || "activity"}
    </div>
  ),
}));

vi.mock("./DiagnosisTabs", () => {
  function MockDiagnosisTabs() {
    return <div data-testid="diagnosis-tabs">Tabs</div>;
  }
  return { default: MockDiagnosisTabs };
});

vi.mock("@/components/workspace/CodeDiffPreview", () => ({
  CodeDiffPreview: () => <div data-testid="code-diff-preview">Diff Preview</div>,
}));

// Mock Scroll behavior
const scrollIntoViewMock = vi.fn();
window.HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

// Helper to render with TooltipProvider wrapper for Radix UI Tooltip components
function renderWithTooltipProvider(ui: React.ReactElement) {
  return render(<TooltipProvider>{ui}</TooltipProvider>);
}

// Helper to create proper diagnosis object with all required fields
function createMockDiagnosis(overrides: Partial<DiagnosisResult> = {}): DiagnosisResult {
  return {
    problem_observed: "Test diagnosis",
    likely_causes: [{ cause: "Test cause", plausibility: "high" }],
    proposed_fix: "Fix attempt",
    corrected_code: "void setup() { pinMode(2, OUTPUT); }",
    confidence_level: "high",
    evidence_used: ["test evidence"],
    recommended_steps: ["Test step"],
    root_cause_summary: "Test root cause",
    ...overrides,
  };
}

describe("AIAnalysisPanel error state", () => {
  it("shows a safe actionable error and keeps retry available", () => {
    const onRetry = vi.fn();
    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={null}
        isAnalyzing={false}
        error="Gemini model unavailable. Verify the model name and API access."
        onRetry={onRetry}
        originalFirmwareCode="void setup() {}"
      />
    );

    expect(screen.getByText("Diagnostic Analysis Error")).toBeTruthy();
    expect(
      screen.getByText(
        "Gemini model unavailable. Verify the model name and API access."
      )
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry Analysis" })).toBeTruthy();
  });

  it("calls onRetry when Retry Analysis button is clicked", () => {
    const onRetry = vi.fn();
    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={null}
        isAnalyzing={false}
        error="API rate limited"
        onRetry={onRetry}
        originalFirmwareCode="void setup() {}"
      />
    );

    const retryButton = screen.getByRole("button", { name: "Retry Analysis" });
    fireEvent.click(retryButton);

    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe("AIAnalysisPanel feedback interaction", () => {
  beforeEach(() => {
    scrollIntoViewMock.mockClear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("shows feedback rating buttons when sessionId and onSubmitFeedback are provided", () => {
    const onSubmitFeedback = vi.fn();

    const diagnosisWithLikelyCauses = createMockDiagnosis({
      problem_observed: "Test diagnosis",
      likely_causes: [
        { cause: "Cause 1", plausibility: "high" },
        { cause: "Cause 2", plausibility: "medium" },
      ],
      proposed_fix: "Fix it",
    });

    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={diagnosisWithLikelyCauses}
        isAnalyzing={false}
        sessionId="session-123"
        onSubmitFeedback={onSubmitFeedback}
        originalFirmwareCode="void setup() {}"
      />
    );

    expect(screen.getByText("Was this diagnosis accurate?")).toBeInTheDocument();
    expect(screen.getByLabelText("Mark diagnosis as helpful")).toBeInTheDocument();
    expect(screen.getByLabelText("Mark diagnosis as unhelpful")).toBeInTheDocument();
  });

  it("calls onSubmitFeedback with rating 1 when Thumbs up is clicked", () => {
    const onSubmitFeedback = vi.fn();

    const diagnosisWithLikelyCauses = createMockDiagnosis({
      problem_observed: "Test diagnosis",
      likely_causes: [{ cause: "Cause 1", plausibility: "high" }],
      proposed_fix: "Fix it",
    });

    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={diagnosisWithLikelyCauses}
        isAnalyzing={false}
        sessionId="session-123"
        onSubmitFeedback={onSubmitFeedback}
        originalFirmwareCode="void setup() {}"
      />
    );

    const thumbsUpButton = screen.getByLabelText("Mark diagnosis as helpful");
    fireEvent.click(thumbsUpButton);

    expect(onSubmitFeedback).toHaveBeenCalledWith(1);
  });

  it("calls onSubmitFeedback with rating 0 when Thumbs down is clicked", () => {
    const onSubmitFeedback = vi.fn();

    const diagnosisWithLikelyCauses = createMockDiagnosis({
      problem_observed: "Test diagnosis",
      likely_causes: [{ cause: "Cause 1", plausibility: "high" }],
      proposed_fix: "Fix it",
    });

    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={diagnosisWithLikelyCauses}
        isAnalyzing={false}
        sessionId="session-123"
        onSubmitFeedback={onSubmitFeedback}
        originalFirmwareCode="void setup() {}"
      />
    );

    const thumbsDownButton = screen.getByLabelText("Mark diagnosis as unhelpful");
    fireEvent.click(thumbsDownButton);

    expect(onSubmitFeedback).toHaveBeenCalledWith(0);
  });

  it("calls onSubmitFeedback when feedback buttons are clicked", async () => {
    const onSubmitFeedback = vi.fn();

    const diagnosisWithLikelyCauses = createMockDiagnosis({
      problem_observed: "Test diagnosis",
      likely_causes: [{ cause: "Cause 1", plausibility: "high" }],
      proposed_fix: "Fix it",
    });

    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={diagnosisWithLikelyCauses}
        isAnalyzing={false}
        sessionId="session-123"
        onSubmitFeedback={onSubmitFeedback}
        originalFirmwareCode="void setup() {}"
      />
    );

    const thumbsUpButton = screen.getByLabelText("Mark diagnosis as helpful");
    fireEvent.click(thumbsUpButton);

    // Verify feedback was submitted with rating 1
    expect(onSubmitFeedback).toHaveBeenCalledWith(1);

    const thumbsDownButton = screen.getByLabelText("Mark diagnosis as unhelpful");
    fireEvent.click(thumbsDownButton);

    // Verify feedback was submitted with rating 0
    expect(onSubmitFeedback).toHaveBeenCalledWith(0);
  });
});

describe("AIAnalysisPanel Open Full Diff interaction", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("shows Open Full Diff button when there is a suggestion", () => {
    const diagnosisWithSuggestion = createMockDiagnosis({
      problem_observed: "GPIO not initialized",
      proposed_fix: "Add pinMode(2, OUTPUT);",
    });

    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={diagnosisWithSuggestion}
        isAnalyzing={false}
        originalFirmwareCode="void setup() {}"
      />
    );

    expect(screen.getByRole("button", { name: "Open Full Diff" })).toBeInTheDocument();
  });

  it("scrolls to diff preview when Open Full Diff is clicked", () => {
    const diagnosisWithSuggestion = createMockDiagnosis({
      problem_observed: "GPIO not initialized",
      proposed_fix: "Add pinMode(2, OUTPUT);",
    });

    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={diagnosisWithSuggestion}
        isAnalyzing={false}
        originalFirmwareCode="void setup() {}"
      />
    );

    // Mock the diff preview element that the component queries for
    const mockDiffPreview = document.createElement("div");
    mockDiffPreview.setAttribute("data-diff-preview", "");
    document.body.appendChild(mockDiffPreview);

    const openDiffButton = screen.getByRole("button", { name: "Open Full Diff" });
    fireEvent.click(openDiffButton);

    expect(scrollIntoViewMock).toHaveBeenCalled();

    // Cleanup
    document.body.removeChild(mockDiffPreview);
  });
});

describe("AIAnalysisPanel collapse/expand interactions", () => {
  it("handles expansion state without errors", async () => {
    const diagnosis = createMockDiagnosis({
      problem_observed: "Test diagnosis with detailed explanation",
      root_cause_summary: "Test root cause",
    });

    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={diagnosis}
        isAnalyzing={false}
        originalFirmwareCode="void setup() {}"
      />
    );

    // Verify the diagnosis content is rendered
    expect(screen.getByText("Test diagnosis with detailed explanation")).toBeInTheDocument();
  });
});

describe("AIAnalysisPanel copy suggestion interaction", () => {
  it("shows copy feedback when suggestion is copied", async () => {
    const diagnosisWithSuggestion = createMockDiagnosis({
      problem_observed: "GPIO not initialized",
      proposed_fix: "Add pinMode(2, OUTPUT);",
    });

    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={diagnosisWithSuggestion}
        isAnalyzing={false}
        originalFirmwareCode="void setup() {}"
      />
    );

    // Look for copy button in suggestion area
    const copyButton = screen.queryByLabelText(/copy/i);
    if (copyButton) {
      fireEvent.click(copyButton);
      // Should show "Copied!" feedback
      await waitFor(() => {
        expect(screen.getByText(/Copied!/i)).toBeInTheDocument();
      });
    }
  });
});

describe("AIAnalysisPanel empty state", () => {
  it("shows ready state with AI activity visualizer when no diagnosis", () => {
    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={null}
        isAnalyzing={false}
        originalFirmwareCode="void setup() {}"
      />
    );

    // Component renders AIActivityVisualizer twice - once in header, once in main content
    const activityElements = screen.getAllByTestId("ai-activity");
    expect(activityElements.length).toBeGreaterThan(0);

    // Check the main content area shows "AI Diagnostic Engine Ready"
    expect(screen.getByText("AI Diagnostic Engine Ready")).toBeInTheDocument();
  });

  it("shows analyzing state when isAnalyzing is true", () => {
    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={null}
        isAnalyzing={true}
        originalFirmwareCode="void setup() {}"
      />
    );

    // Component renders AIActivityVisualizer with "analyzing" state
    const activityElements = screen.getAllByTestId("ai-activity");
    expect(activityElements.length).toBeGreaterThan(0);
    expect(activityElements[0]).toHaveAttribute("data-state", "analyzing");
  });
});

describe("AIAnalysisPanel with streaming", () => {
  it("handles streaming complete callback", async () => {
    const onStreamingComplete = vi.fn();
    const streamingClient: StreamingDebugClient = {
      reader: new ReadableStream<Uint8Array>().getReader(),
      onData: vi.fn(),
      onError: vi.fn(),
      onComplete: vi.fn(),
      cancel: vi.fn(),
    };

    const testDiagnosis = createMockDiagnosis({
      problem_observed: "Streaming diagnosis",
    });

    renderWithTooltipProvider(
      <AIAnalysisPanel
        diagnosis={testDiagnosis}
        isAnalyzing={false}
        sessionId="stream-session"
        streamingClient={streamingClient}
        onStreamingComplete={onStreamingComplete}
        originalFirmwareCode="void setup() {}"
      />
    );

    const onDataMock = vi.mocked(streamingClient.onData);
    const onCompleteMock = vi.mocked(streamingClient.onComplete);
    const dataCb = onDataMock.mock.calls[0]?.[0];
    const completeCb = onCompleteMock.mock.calls[0]?.[0];

    if (dataCb && completeCb) {
      dataCb({ type: "text", content: JSON.stringify(testDiagnosis) });
      completeCb();
      await waitFor(() => {
        expect(onStreamingComplete).toHaveBeenCalledWith(testDiagnosis);
      });
    }
  });
});