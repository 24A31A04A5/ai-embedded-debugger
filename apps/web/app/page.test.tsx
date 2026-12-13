import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import HomePage from "@/app/page";

const pushMock = vi.fn();
const prefetchMock = vi.fn();

const apiMocks = {
  getProjects: vi.fn(),
  createProject: vi.fn(),
  deleteProject: vi.fn(),
  listSessions: vi.fn(),
  listDocuments: vi.fn(),
  listFiles: vi.fn(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    prefetch: prefetchMock,
  }),
}));

vi.mock("@clerk/nextjs", () => ({
  Show: ({
    when,
    children,
  }: React.PropsWithChildren<{ when: "signed-in" | "signed-out" }>) =>
    when === "signed-in" ? <>{children}</> : null,
  SignInButton: ({ children }: React.PropsWithChildren) => <>{children}</>,
  UserButton: () => <div data-testid="clerk-user-button" />,
  useAuth: () => ({ isSignedIn: true }),
  useUser: () => ({ user: { firstName: "Kishore" } }),
}));

vi.mock("@/lib/api-client", () => ({
  useApiClient: () => apiMocks,
  getApiBaseUrl: () => "http://localhost:8000",
}));

vi.mock("@/components/ai/BenchmarkResultsCard", () => ({
  BenchmarkResultsCard: () => <div data-testid="benchmark-card" />,
}));

vi.mock("@/components/ai/SampleProjectData", () => ({
  SampleProjectCard: () => <div data-testid="sample-card" />,
}));

vi.mock("@/components/brand/BrandLogo", () => ({
  BrandLogo: () => <div data-testid="brand-logo" />,
}));

vi.mock("@/components/ui/theme-toggle", () => ({
  ThemeToggle: () => <button type="button" aria-label="Toggle theme" />,
}));

vi.mock("@/components/workspace/CreateProjectDialog", () => ({
  CreateProjectDialog: () => null,
}));

vi.mock("@/components/workspace/DeleteProjectDialog", () => ({
  DeleteProjectDialog: () => null,
}));

describe("HomePage navigation and runtime status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    apiMocks.getProjects.mockResolvedValue([{ id: "proj-1", name: "ESP32 Blink" }]);
    apiMocks.listSessions.mockResolvedValue([]);
    apiMocks.listDocuments.mockResolvedValue([]);
    apiMocks.listFiles.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("navigates on a single click with loading feedback and displays live system status without hardcoded claims", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        api_status: "ok",
        version: "0.1.0",
        database_reachable: true,
        ai_provider: "groq",
        ai_model: "openai/gpt-oss-120b",
        ai_configured: true,
        rag_backend: "PostgreSQL Hybrid (BM25 + pgvector)",
        storage_backend: "local",
        compiler_verify_enabled: false,
        compiler_verify_mode: "disabled_in_production",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<HomePage />);

    expect(await screen.findByText("groq · openai/gpt-oss-120b")).toBeTruthy();
    expect(screen.getByText("PostgreSQL Hybrid (BM25 + pgvector)")).toBeTruthy();
    expect(screen.getByText("Disabled (sandbox req.)")).toBeTruthy();
    expect(screen.queryByText("Gemini 3.6 Flash")).toBeNull();
    expect(screen.queryByText("ChromaDB Active")).toBeNull();

    const startBtn = screen.getByRole("button", { name: /Start Debugging/i });
    fireEvent.click(startBtn);
    fireEvent.click(startBtn);

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith("/workspace");
    expect(screen.getByText("Opening Workspace...")).toBeTruthy();
  });

  it("reports Not verified when backend status endpoint is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network offline")));

    render(<HomePage />);

    await waitFor(() => {
      expect(screen.getByText("Unreachable")).toBeTruthy();
      expect(screen.getAllByText("Not verified").length).toBeGreaterThanOrEqual(3);
    });
    expect(screen.queryByText("Gemini 3.6 Flash")).toBeNull();
    expect(screen.queryByText("ChromaDB Active")).toBeNull();
  });
});
