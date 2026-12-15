import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  useApiClient,
  type DebugSessionDetail,
} from "./api-client";

const { getTokenMock } = vi.hoisted(() => ({
  getTokenMock: vi.fn(),
}));

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ getToken: getTokenMock }),
}));

describe("useApiClient analysis workflow", () => {
  beforeEach(() => {
    getTokenMock.mockReset().mockResolvedValue("test-clerk-token");
    vi.unstubAllGlobals();
  });

  it("sends an authenticated Analyze request and returns the mocked session response", async () => {
    const session = {
      id: "session-1",
      project_id: "project-1",
      title: "Mock firmware analysis",
      created_at: "2026-12-03T00:00:00Z",
      updated_at: "2026-12-03T00:00:00Z",
      messages: [
        {
          id: "message-1",
          session_id: "session-1",
          role: "assistant",
          content: '{"problem_observed":"Mocked analysis"}',
          token_usage: null,
          created_at: "2026-12-03T00:00:00Z",
        },
      ],
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(session), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApiClient());

    let response: DebugSessionDetail | undefined;
    await act(async () => {
      response = await result.current.createSession(
        "project-1",
        "void setup() {}",
        "error: expected ';'",
        "boot failed"
      );
    });

    expect(response).toEqual(session);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8000/v1/projects/project-1/sessions");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer test-clerk-token"
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      title: "Untitled Session",
      firmware_code: "void setup() {}",
      compiler_output: "error: expected ';'",
      serial_logs: "boot failed",
    });
  });

  it("converts backend AI failure categories into useful frontend errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            detail: {
              code: "AI_MODEL_UNAVAILABLE",
              message: "Gemini model unavailable. Verify the model name and API access.",
              retryable: false,
            },
          }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        )
      )
    );
    const { result } = renderHook(() => useApiClient());

    await expect(
      result.current.createSession("project-1", "void setup() {}", "", "")
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 500,
      code: "AI_MODEL_UNAVAILABLE",
      retryable: false,
      message: "Gemini model unavailable. Verify the model name and API access.",
    } satisfies Partial<ApiError>);
  });

  it("reports an actionable error when the API cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const { result } = renderHook(() => useApiClient());

    await expect(
      result.current.createSession("project-1", "void setup() {}", "", "")
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 0,
      code: "API_UNREACHABLE",
      retryable: true,
      message: "Could not reach the API. Check that the backend is running, then try again.",
    } satisfies Partial<ApiError>);
  });

  it("uploads files as authenticated multipart form data", async () => {
    const metadata = {
      id: "file-1",
      project_id: "project-1",
      filename: "sketch.ino",
      file_type: "code",
      size_bytes: 17,
      checksum: "checksum",
      created_at: "2026-12-03T00:00:00Z",
      updated_at: "2026-12-03T00:00:00Z",
      download_url: null,
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(metadata), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApiClient());
    const file = new File(["void setup() {}"], "sketch.ino", {
      type: "text/plain",
    });

    await act(async () => {
      await result.current.uploadFile("project-1", file);
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8000/v1/projects/project-1/files/upload");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer test-clerk-token"
    );
    expect(new Headers(init?.headers).has("Content-Type")).toBe(false);
    expect(init?.body).toBeInstanceOf(FormData);
  });

  it("sends streaming analysis as authenticated JSON and cancels the reader cleanly", async () => {
    let streamCancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('data: {"text":"partial"}\n\n')
        );
      },
      cancel() {
        streamCancelled = true;
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(body));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApiClient());
    const abortController = new AbortController();

    const stream = await result.current.analyzeDebugStream(
      "project-1",
      "firmware source",
      "",
      "",
      { userQuestion: "Why did it reset?" },
      abortController.signal
    );
    const onData = vi.fn();
    const onComplete = vi.fn();
    stream.onData(onData);
    stream.onComplete(onComplete);

    await waitFor(() => expect(onData).toHaveBeenCalledWith({
      type: "text",
      content: "partial",
    }));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8000/v1/projects/project-1/debug/stream");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer test-clerk-token"
    );
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
    expect(init?.signal).toBe(abortController.signal);
    expect(JSON.parse(String(init?.body))).toMatchObject({
      firmware_code: "firmware source",
      user_question: "Why did it reset?",
    });

    act(() => stream.cancel());
    await waitFor(() => expect(streamCancelled).toBe(true));
    expect(onComplete).not.toHaveBeenCalled();
  });
});

describe("useApiClient auth readiness", () => {
  it("never sends an unauthenticated request while Clerk has no session token", async () => {
    getTokenMock.mockReset().mockResolvedValue(null);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApiClient());

    await expect(result.current.getProjects()).rejects.toMatchObject({
      status: 401,
      code: "AUTH_NOT_READY",
      retryable: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

