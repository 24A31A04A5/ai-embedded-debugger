import { useAuth } from "@clerk/nextjs";
import { useCallback, useMemo } from "react";

import type { DebugResponse } from "../types/debug";

/**
 * Normalizes the configured API URL:
 * - Trims trailing slashes
 * - Appends /v1 if omitted
 * - Falls back to http://localhost:8000/v1 for local development
 */
export function getApiBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!envUrl || !envUrl.trim()) {
    return "http://localhost:8000/v1";
  }
  const trimmed = envUrl.trim().replace(/\/+$/, "");
  if (!trimmed.endsWith("/v1")) {
    return `${trimmed}/v1`;
  }
  return trimmed;
}

const API_URL = getApiBaseUrl();

export type ProjectFileMetadata = {
  id: string;
  project_id: string;
  filename: string;
  file_type: "code" | "log";
  size_bytes: number;
  checksum: string;
  created_at: string;
  updated_at: string;
  download_url: string | null;
};

export type ProjectFileContent = {
  metadata: ProjectFileMetadata;
  content: string;
};

/* ── Session types ── */

export type DebugSessionSummary = {
  id: string;
  project_id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type DebugMessageResponse = {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  token_usage: number | null;
  created_at: string;
};

export type DebugSessionDetail = {
  id: string;
  project_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: DebugMessageResponse[];
};

/* ── Feedback types ── */

export type FeedbackResponse = {
  id: string;
  user_id: string;
  session_id: string;
  rating: number;
  reason: string | null;
  created_at: string;
};

/* ── Document types (Phase 3.1) ── */

export type DocumentMetadata = {
  id: string;
  project_id: string;
  filename: string;
  version: string | null;
  size_bytes: number;
  checksum: string;
  extraction_status: "pending" | "processing" | "ready" | "failed";
  page_count: number | null;
  download_url: string | null;
  error_message: string | null;
  metadata_json: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
};

export type DocumentDetail = DocumentMetadata & {
  extracted_text: string | null;
  text_length: number;
};

/* ── Document Search types (Phase 3.3) ── */

export type DocumentSearchResultItem = {
  chunk_id: string;
  document_id: string;
  document_name: string;
  content: string;
  page_number: number | null;
  chunk_index: number;
  similarity_score: number;
  metadata_json: Record<string, unknown> | null;
};

export type DocumentSearchResponse = {
  query: string;
  results: DocumentSearchResultItem[];
  total_results: number;
};

/* ── Board Detection Types (Phase 10.3) ── */

export const BOARD_TYPES = [
  { value: "esp32", label: "ESP32 / ESP32-S2 / ESP32-S3", icon: "🛰️", defaultBaudRate: 115200 },
  { value: "arduino-uno", label: "Arduino Uno / Nano", icon: "🟦", defaultBaudRate: 115200 },
  { value: "esp8266", label: "ESP8266 (NodeMCU, Wemos)", icon: "🟠", defaultBaudRate: 115200 },
  { value: "arduino-mega", label: "Arduino Mega / Leonardo", icon: "🟥", defaultBaudRate: 115200 },
  { value: "stm32", label: "STM32 (Blue Pill, Nucleo)", icon: "🟢", defaultBaudRate: 115200 },
  { value: "raspberry-pi-pico", label: "Raspberry Pi Pico / RP2040", icon: "🟣", defaultBaudRate: 115200 },
  { value: "teensy", label: "Teensy 4.x / 3.x", icon: "🟥", defaultBaudRate: 115200 },
  { value: "arduino-nano33", label: "Arduino Nano 33 BLE / IoT", icon: "🟡", defaultBaudRate: 115200 },
  { value: "custom", label: "Custom / Other", icon: "⚙️", defaultBaudRate: 115200 },
] as const;

export type BoardType = (typeof BOARD_TYPES)[number]["value"];

export interface BoardDetectionResult {
  board: BoardType;
  baudRate: number;
  description: string;
}

/* ── Streaming Debug Response types (Phase 11.1) ── */

export type StreamingDebugChunk = {
  type: "text" | "done" | "error";
  content: string;
  timestamp?: string;
};

export type DebugRequestPayload = {
  firmware_code: string;
  compiler_output: string;
  serial_logs: string;
  user_question?: string;
  selected_file_ids?: string[];
  selected_document_ids?: string[];
  session_id?: string;
  board_type?: BoardType;
};

/* ── Compiler Verification types ── */

export type VerifyDiagnostic = {
  file: string;
  line: number | null;
  column: number | null;
  severity: "error" | "warning" | "note" | "info";
  message: string;
};

export type VerifyResponse = {
  available: boolean;
  supported: boolean;
  success: boolean;
  board_type: string;
  fqbn?: string | null;
  toolchain?: string | null;
  compiler_output: string;
  diagnostics: VerifyDiagnostic[];
  duration_ms: number;
  program_bytes?: number | null;
  ram_bytes?: number | null;
  unavailable_reason?: string | null;
};

export type VerifyBoardCapability = {
  board_type: string;
  supported: boolean;
  fqbn?: string | null;
  toolchain?: string | null;
  reason?: string | null;
};

export type VerifyCapabilitiesResponse = {
  arduino_cli_found: boolean;
  installed_cores: string[];
  boards: VerifyBoardCapability[];
};

export type SystemStatusResponse = {
  api_status: "ok" | "degraded";
  version: string;
  database_reachable: boolean;
  ai_provider: string;
  ai_model: string;
  ai_configured: boolean;
  rag_backend: string;
  storage_backend: string;
  compiler_verify_enabled: boolean;
  compiler_verify_mode: string;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly retryable?: boolean
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function createApiError(response: Response): Promise<ApiError> {
  const body = await response.text();
  let detail: unknown = body;

  if (body) {
    try {
      const payload: unknown = JSON.parse(body);
      if (payload && typeof payload === "object" && "detail" in payload) {
        detail = payload.detail;
      } else {
        detail = payload;
      }
    } catch {
      detail = body;
    }
  }

  if (detail && typeof detail === "object") {
    const data = detail as Record<string, unknown>;
    const message =
      typeof data.message === "string"
        ? data.message
        : `API Error: ${response.statusText || response.status}`;
    return new ApiError(
      message,
      response.status,
      typeof data.code === "string" ? data.code : undefined,
      typeof data.retryable === "boolean" ? data.retryable : undefined
    );
  }

  return new ApiError(
    typeof detail === "string" && detail
      ? detail
      : `API Error: ${response.statusText || response.status}`,
    response.status
  );
}

async function fetchWithNetworkErrors(
  url: string,
  options: RequestInit
): Promise<Response> {
  try {
    return await fetch(url, options);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      "Could not reach the API. Check that the backend is running, then try again.",
      0,
      "API_UNREACHABLE",
      true
    );
  }
}

/**
 * Interface for streaming debug client - provides callback-based event handling
 * for SSE/streaming responses.
 */
export interface StreamingDebugClient {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  onData: (callback: (chunk: StreamingDebugChunk) => void) => void;
  onError: (callback: (error: Error) => void) => void;
  onComplete: (callback: () => void) => void;
  cancel: () => void;
}

/**
 * Clerk returns a null token until its client has loaded the session (for example on a
 * direct page refresh). Sending the request anyway yields a 401 that callers would read as
 * an empty account, so fail fast with a retryable error instead.
 */
function requireToken(token: string | null): string {
  if (!token) {
    throw new ApiError(
      "Your session is still loading. Please try again in a moment.",
      401,
      "AUTH_NOT_READY",
      true
    );
  }
  return token;
}

export function useApiClient() {
  const { getToken } = useAuth();

  const fetchWithAuth = useCallback(
    async (endpoint: string, options: RequestInit = {}) => {
      const token = requireToken(await getToken());

      const headers = new Headers(options.headers);
      headers.set("Authorization", `Bearer ${token}`);
      headers.set("Content-Type", "application/json");

      const response = await fetchWithNetworkErrors(`${API_URL}${endpoint}`, {
        ...options,
        headers,
      });

      if (!response.ok) {
        throw await createApiError(response);
      }

      // Handle 204 No Content
      if (response.status === 204) return null;

      return response.json();
    },
    [getToken]
  );

  /** Fetch without auto-setting Content-Type (for FormData uploads). */
  const fetchRawAuth = useCallback(
    async (endpoint: string, options: RequestInit = {}) => {
      const token = requireToken(await getToken());

      const headers = new Headers(options.headers);
      headers.set("Authorization", `Bearer ${token}`);
      // Do NOT set Content-Type — browser will set it with multipart boundary

      const response = await fetchWithNetworkErrors(`${API_URL}${endpoint}`, {
        ...options,
        headers,
      });

      if (!response.ok) {
        throw await createApiError(response);
      }

      if (response.status === 204) return null;
      return response.json();
    },
    [getToken]
  );

  return useMemo(
    () => ({
      // ── Projects ──
      getProjects: () => fetchWithAuth("/projects"),
      createProject: (name: string, description?: string) =>
        fetchWithAuth("/projects", {
          method: "POST",
          body: JSON.stringify({ name, description }),
        }),
      deleteProject: (projectId: string): Promise<null> =>
        fetchWithAuth(`/projects/${projectId}`, { method: "DELETE" }),
      getSystemStatus: (): Promise<SystemStatusResponse> =>
        fetchWithAuth("/system/status"),

      // ── Debug (non-streaming, Phase 11.1 fallback) ──
      analyzeDebug: (
        projectId: string,
        firmwareCode: string,
        compilerOutput: string,
        serialLogs: string,
        options?: {
          userQuestion?: string;
          selectedFileIds?: string[];
          selectedDocumentIds?: string[];
          sessionId?: string;
          boardType?: BoardType;
        }
      ): Promise<DebugResponse> =>
        fetchWithAuth(`/projects/${projectId}/debug`, {
          method: "POST",
          body: JSON.stringify({
            firmware_code: firmwareCode,
            compiler_output: compilerOutput,
            serial_logs: serialLogs,
            user_question: options?.userQuestion,
            selected_file_ids: options?.selectedFileIds,
            selected_document_ids: options?.selectedDocumentIds,
            session_id: options?.sessionId,
            board_type: options?.boardType,
          }),
        }),

      // ── Debug Streaming (Phase 11.1) ──
      analyzeDebugStream: async (
        projectId: string,
        firmwareCode: string,
        compilerOutput: string,
        serialLogs: string,
        options?: {
          userQuestion?: string;
          selectedFileIds?: string[];
          selectedDocumentIds?: string[];
          sessionId?: string;
          boardType?: BoardType;
        },
        abortSignal?: AbortSignal
      ): Promise<StreamingDebugClient> => {
        const token = await getToken();

        const streamUrl = `${API_URL}/projects/${projectId}/debug/stream`;

        const headers = new Headers();
        if (token) {
          headers.set("Authorization", `Bearer ${token}`);
        }
        headers.set("Content-Type", "application/json");

        const body = JSON.stringify({
          firmware_code: firmwareCode,
          compiler_output: compilerOutput,
          serial_logs: serialLogs,
          user_question: options?.userQuestion,
          selected_file_ids: options?.selectedFileIds,
          selected_document_ids: options?.selectedDocumentIds,
          session_id: options?.sessionId,
          board_type: options?.boardType,
        });

        const response = await fetch(streamUrl, {
          method: "POST",
          headers,
          body,
          signal: abortSignal,
        });

        if (!response.ok) {
          throw await createApiError(response);
        }

        if (!response.body) {
          throw new Error("No response body for streaming");
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        let dataCallback: ((chunk: StreamingDebugChunk) => void) | null = null;
        let errorCallback: ((error: Error) => void) | null = null;
        let completeCallback: (() => void) | null = null;
        const bufferedData: StreamingDebugChunk[] = [];
        const bufferedErrors: Error[] = [];
        let isCancelled = false;
        let isComplete = false;

        const invokeData = (chunk: StreamingDebugChunk): void => {
          if (dataCallback) dataCallback(chunk);
          else bufferedData.push(chunk);
        };
        const invokeError = (error: Error): void => {
          if (errorCallback) errorCallback(error);
          else bufferedErrors.push(error);
        };
        const invokeComplete = (): void => {
          if (isComplete) return;
          isComplete = true;
          completeCallback?.();
        };

        (async () => {
          let pending = "";
          try {
            while (!isCancelled) {
              const { done, value } = await reader.read();
              if (done) {
                pending += decoder.decode();
                if (pending) processLine(pending);
                if (!isCancelled) invokeComplete();
                break;
              }

              pending += decoder.decode(value, { stream: true });
              const lines = pending.split(/\r?\n/);
              pending = lines.pop() ?? "";

              for (const line of lines) {
                processLine(line);
                if (isCancelled) break;
              }
            }
          } catch (err) {
            if (!isCancelled && err instanceof DOMException && err.name === "AbortError") {
              // Aborting the request is expected during component cleanup.
            } else if (!isCancelled) {
              invokeError(err instanceof Error ? err : new Error(String(err)));
            }
          } finally {
            reader.releaseLock();
          }
        })();

        function processLine(line: string): void {
          const normalized = line.replace(/\r$/, "");
          if (normalized.startsWith("data:")) {
            const jsonStr = normalized.slice(5).trimStart();
            if (!jsonStr) return;

            let parsed: unknown;
            try {
              parsed = JSON.parse(jsonStr);
            } catch {
              invokeError(new Error("Received malformed data from the analysis stream."));
              isCancelled = true;
              void reader.cancel().catch(() => {});
              return;
            }

            if (!parsed || typeof parsed !== "object") {
              invokeError(new Error("Received malformed data from the analysis stream."));
              isCancelled = true;
              void reader.cancel().catch(() => {});
              return;
            }

            const data = parsed as Record<string, unknown>;
            if (typeof data.text === "string") {
              invokeData({ type: "text", content: data.text });
            } else if (typeof data.error === "string") {
              invokeError(new Error(data.error));
            } else if (data.complete === true) {
              invokeComplete();
            }
          } else if (normalized.startsWith("event: ")) {
            const eventType = normalized.slice(7);
            if (eventType === "timeout") {
              invokeError(new Error("Analysis stream timed out."));
            } else if (eventType === "cancelled") {
              invokeError(new Error("Analysis stream was cancelled."));
            }
          }
        }

        return {
          reader,
          onData: (cb: (chunk: StreamingDebugChunk) => void) => {
            dataCallback = cb;
            bufferedData.splice(0).forEach((chunk) => cb(chunk));
          },
          onError: (cb: (error: Error) => void) => {
            errorCallback = cb;
            bufferedErrors.splice(0).forEach(cb);
          },
          onComplete: (cb: () => void) => {
            completeCallback = cb;
            if (isComplete) cb();
          },
          cancel: () => {
            isCancelled = true;
            void reader.cancel().catch(() => {
              // Cancellation is intentional; the read loop handles other failures.
            });
          },
        };
      },

      // ── Streaming Helper: Create reader for manual streaming ──
      /* eslint-disable @typescript-eslint/no-unused-vars */
      createDebugStreamReader: async (
        _projectId: string,
        _payload: DebugRequestPayload,
        _abortSignal?: AbortSignal
      ): Promise<StreamingDebugClient | null> => {
        /* eslint-enable @typescript-eslint/no-unused-vars */
        // Use the main streaming method
        return null;
      },

      // ── Files ──
      uploadFile: (projectId: string, file: File): Promise<ProjectFileMetadata> => {
        const formData = new FormData();
        formData.append("file", file);
        return fetchRawAuth(`/projects/${projectId}/files/upload`, {
          method: "POST",
          body: formData,
        });
      },

      listFiles: (projectId: string): Promise<ProjectFileMetadata[]> =>
        fetchWithAuth(`/projects/${projectId}/files`),

      getFileContent: (projectId: string, fileId: string): Promise<ProjectFileContent> =>
        fetchWithAuth(`/projects/${projectId}/files/${fileId}`),

      updateFile: (
        projectId: string,
        fileId: string,
        content: string,
        filename?: string
      ): Promise<ProjectFileMetadata> =>
        fetchWithAuth(`/projects/${projectId}/files/${fileId}`, {
          method: "PUT",
          body: JSON.stringify({ content, filename }),
        }),

      deleteFile: (projectId: string, fileId: string): Promise<null> =>
        fetchWithAuth(`/projects/${projectId}/files/${fileId}`, { method: "DELETE" }),

      // ── Verify (Real Compiler) ──
      getVerifyCapabilities: (): Promise<VerifyCapabilitiesResponse> =>
        fetchWithAuth("/verify/capabilities"),

      verifyProject: (
        projectId: string,
        payload: {
          board_type: BoardType;
          filename: string;
          content: string;
          files?: Array<{ filename: string; content: string }>;
        }
      ): Promise<VerifyResponse> =>
        fetchWithAuth(`/projects/${projectId}/verify`, {
          method: "POST",
          body: JSON.stringify(payload),
        }),

      // ── Sessions (Phase 2.2) ──
      createSession: (
        projectId: string,
        firmwareCode: string,
        compilerOutput: string,
        serialLogs: string,
        title?: string,
        options?: {
          userQuestion?: string;
          selectedFileIds?: string[];
          selectedDocumentIds?: string[];
          boardType?: BoardType;
        }
      ): Promise<DebugSessionDetail> =>
        fetchWithAuth(`/projects/${projectId}/sessions`, {
          method: "POST",
          body: JSON.stringify({
            title: title || "Untitled Session",
            firmware_code: firmwareCode,
            compiler_output: compilerOutput,
            serial_logs: serialLogs,
            user_question: options?.userQuestion,
            selected_file_ids: options?.selectedFileIds,
            selected_document_ids: options?.selectedDocumentIds,
            board_type: options?.boardType,
          }),
        }),

      listSessions: (projectId: string): Promise<DebugSessionSummary[]> =>
        fetchWithAuth(`/projects/${projectId}/sessions`),

      getSession: (projectId: string, sessionId: string): Promise<DebugSessionDetail> =>
        fetchWithAuth(`/projects/${projectId}/sessions/${sessionId}`),

      deleteSession: (projectId: string, sessionId: string): Promise<null> =>
        fetchWithAuth(`/projects/${projectId}/sessions/${sessionId}`, {
          method: "DELETE",
        }),

      // ── Feedback (Phase 2.2) ──
      submitFeedback: (
        sessionId: string,
        rating: number,
        reason?: string
      ): Promise<FeedbackResponse> =>
        fetchWithAuth(`/sessions/${sessionId}/feedback`, {
          method: "POST",
          body: JSON.stringify({ rating, reason: reason || null }),
        }),

      getFeedback: (sessionId: string): Promise<FeedbackResponse | null> =>
        fetchWithAuth(`/sessions/${sessionId}/feedback`),

      // ── Documents (Phase 3.1) ──
      uploadDocument: (
        projectId: string,
        file: File,
        version?: string
      ): Promise<DocumentMetadata> => {
        const formData = new FormData();
        formData.append("file", file);
        if (version) {
          formData.append("version", version);
        }
        return fetchRawAuth(`/projects/${projectId}/documents/upload`, {
          method: "POST",
          body: formData,
        });
      },

      listDocuments: (projectId: string): Promise<DocumentMetadata[]> =>
        fetchWithAuth(`/projects/${projectId}/documents`),

      getDocument: (
        projectId: string,
        documentId: string
      ): Promise<DocumentDetail> =>
        fetchWithAuth(`/projects/${projectId}/documents/${documentId}`),

      deleteDocument: (
        projectId: string,
        documentId: string
      ): Promise<null> =>
        fetchWithAuth(`/projects/${projectId}/documents/${documentId}`, {
          method: "DELETE",
        }),

      // ── Document Search (Phase 3.3) ──
      searchDocuments: (
        projectId: string,
        query: string,
        options?: {
          topK?: number;
          similarityThreshold?: number;
          documentIds?: string[];
        }
      ): Promise<DocumentSearchResponse> =>
        fetchWithAuth(`/projects/${projectId}/documents/search`, {
          method: "POST",
          body: JSON.stringify({
            query,
            top_k: options?.topK ?? 5,
            similarity_threshold: options?.similarityThreshold ?? 0.0,
            document_ids: options?.documentIds,
          }),
        }),

      // ── Serial Connection (Phase 10.1) ──
      testSerialConnection: (
        baudRate: number,
        dataBits: number,
        parity: "none" | "even" | "odd",
        stopBits: number,
        xOnXOff: boolean
      ): Promise<boolean> =>
        fetchWithAuth("/serial/test", {
          method: "POST",
          body: JSON.stringify({
            baud_rate: baudRate,
            data_bits: dataBits,
            parity,
            stop_bits: stopBits,
            x_on_x_off: xOnXOff,
          }),
        }),

      // ── ESP32 Crash Analysis (Phase 10.3) ──
      analyzeCrashLog: (
        projectId: string,
        crashLog: string
      ): Promise<CrashAnalysisResult> =>
        fetchWithAuth(`/projects/${projectId}/crash-analyze`, {
          method: "POST",
          body: JSON.stringify({ crash_log: crashLog }),
        }),
    }),
    [fetchWithAuth, fetchRawAuth, getToken]
  );
}

/* ── Crash Analysis Result type (Phase 10.3) ── */
export interface CrashFrame {
  function?: string;
  offset?: number;
  module?: string;
}

export interface CrashBacktrace {
  frames: CrashFrame[];
  full: string;
}

export interface CrashAnalysisResult {
  type: string;
  reason?: string;
  crash?: string;
  registers?: Record<string, string>;
  backtrace?: CrashBacktrace;
  likelyCause: string;
  suggestedActions: string[];
  rawLog: string;
}