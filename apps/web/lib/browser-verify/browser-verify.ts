/**
 * Client for the in-browser Arduino Uno compiler. Spawns the Web Worker, enforces a timeout
 * (terminating the worker), and maps the compiler's genuine output to the VerifyResponse shape
 * the workspace already renders. Only Arduino Uno/Nano (ATmega328P) is supported here; ESP32
 * and other boards keep their existing server/local Arduino IDE paths.
 */
import type { VerifyResponse } from "@/lib/api-client";

import {
  AVR_TOOLCHAIN_LABEL,
  UNO_FQBN,
  UNO_MAX_PROGRAM_BYTES,
  UNO_MAX_RAM_BYTES,
  type AvrDiagnostic,
  type CompileStage,
  type WorkerMessage,
  BUNDLED_LIBRARIES,
  missingLibraryHeader,
  parseGccDiagnostics,
  sanitizeSketchName,
} from "./avr-pipeline";

export const BROWSER_VERIFY_BOARDS = ["arduino-uno"] as const;
export const BROWSER_VERIFY_EXTENSIONS = [".ino", ".cpp"] as const;
export const BROWSER_VERIFY_TIMEOUT_MS = 120_000;
export const BROWSER_VERIFY_MAX_SOURCE_BYTES = 256 * 1024;

export function browserVerifySupportedBoard(board: string | null | undefined): boolean {
  return !!board && (BROWSER_VERIFY_BOARDS as readonly string[]).includes(board);
}

const ESP32_FAMILY = new Set(["esp32", "esp8266"]);

/**
 * Plain-language reason shown when a board can be selected but cannot be verified on this
 * deployment. ESP32 needs the Xtensa GCC + ESP-IDF toolchain, which is far too large to ship to
 * a browser and has no free sandboxed runner, so EmbedIQ does not claim online ESP32 compiles.
 */
export function boardVerifyUnavailableReason(
  board: string,
  serverReason?: string | null
): string {
  if (ESP32_FAMILY.has(board)) {
    return (
      "ESP32 Verify isn't available online. The ESP32 compiler (Xtensa GCC with ESP-IDF) is too " +
      "large to run in a browser, and EmbedIQ has no free sandboxed server to run it. Compile with " +
      "the Arduino IDE on your computer; AI diagnostics and Web Serial still work here."
    );
  }
  return (
    serverReason ||
    "Verify isn't available for this board on this deployment. Only Arduino Uno/Nano compiles " +
      "in the browser; use the Arduino IDE on your computer for other boards."
  );
}

export function browserVerifyEnvironmentIssue(): string | null {
  if (typeof window === "undefined") return "Browser verification runs only in the browser.";
  if (typeof Worker === "undefined") return "This browser does not support Web Workers.";
  if (typeof WebAssembly === "undefined") return "This browser does not support WebAssembly.";
  if (typeof DecompressionStream === "undefined")
    return "This browser is too old for the in-browser compiler (DecompressionStream missing).";
  return null;
}

export function browserVerifyFileIssue(filename: string | null | undefined): string | null {
  const name = (filename || "sketch.ino").toLowerCase();
  return BROWSER_VERIFY_EXTENSIONS.some((ext) => name.endsWith(ext))
    ? null
    : "The in-browser Uno compiler verifies .ino and .cpp files.";
}

const STAGE_LABEL: Record<CompileStage, string> = {
  download: "Loading compiler…",
  compile: "Compiling…",
  assemble: "Assembling…",
  link: "Linking…",
  hex: "Creating HEX…",
};

let worker: Worker | null = null;
let nextId = 1;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./avr-compiler.worker.ts", import.meta.url), { type: "module" });
  }
  return worker;
}

function resetWorker(): void {
  worker?.terminate();
  worker = null;
}

function unavailable(reason: string, durationMs = 0): VerifyResponse {
  return {
    available: false,
    supported: true,
    success: false,
    board_type: "arduino-uno",
    fqbn: UNO_FQBN,
    toolchain: AVR_TOOLCHAIN_LABEL,
    compiler_output: reason,
    diagnostics: [],
    duration_ms: durationMs,
    program_bytes: null,
    ram_bytes: null,
    unavailable_reason: reason,
  };
}

export function buildVerifyResponse(
  msg: Extract<WorkerMessage, { type: "result" }>,
  filename: string
): VerifyResponse {
  const sketch = sanitizeSketchName(filename);
  const diagnostics: AvrDiagnostic[] = parseGccDiagnostics(msg.stderr, sketch);
  const lines: string[] = [];
  if (msg.stderr.trim()) lines.push(msg.stderr.trimEnd());

  const missing = missingLibraryHeader(diagnostics);
  if (missing) {
    lines.push(
      `Note: ${missing} is not available in the in-browser compiler. Bundled libraries: ${BUNDLED_LIBRARIES.join(", ")}. Verify sketches that use other libraries in the Arduino IDE.`
    );
  }

  if (msg.success && msg.programBytes !== null && msg.ramBytes !== null) {
    const pp = Math.round((msg.programBytes / UNO_MAX_PROGRAM_BYTES) * 100);
    const rp = Math.round((msg.ramBytes / UNO_MAX_RAM_BYTES) * 100);
    lines.push(
      `Sketch uses ${msg.programBytes} bytes (${pp}%) of program storage space. Maximum is ${UNO_MAX_PROGRAM_BYTES} bytes.`,
      `Global variables use ${msg.ramBytes} bytes (${rp}%) of dynamic memory. Maximum is ${UNO_MAX_RAM_BYTES} bytes.`,
      "Sizes come from the in-browser build, which does not use link-time optimisation; the Arduino IDE usually reports a smaller program size."
    );
    if (msg.programBytes > UNO_MAX_PROGRAM_BYTES || msg.ramBytes > UNO_MAX_RAM_BYTES) {
      diagnostics.push({
        file: sketch,
        line: null,
        column: null,
        severity: "warning",
        message:
          "The in-browser build exceeds the Uno's memory limits. Confirm in the Arduino IDE, whose optimised build is usually smaller.",
      });
    }
  } else if (!msg.success && diagnostics.every((d) => d.severity !== "error")) {
    lines.push(`Compilation failed during the ${msg.stage} step.`);
  }

  return {
    available: true,
    supported: true,
    success: msg.success,
    board_type: "arduino-uno",
    fqbn: UNO_FQBN,
    toolchain: AVR_TOOLCHAIN_LABEL,
    compiler_output: lines.join("\n"),
    diagnostics,
    duration_ms: msg.durationMs,
    program_bytes: msg.success ? msg.programBytes : null,
    ram_bytes: msg.success ? msg.ramBytes : null,
    unavailable_reason: null,
  };
}

export async function verifyInBrowser(
  filename: string,
  source: string,
  onProgress?: (label: string) => void,
  timeoutMs = BROWSER_VERIFY_TIMEOUT_MS
): Promise<VerifyResponse> {
  const envIssue = browserVerifyEnvironmentIssue();
  if (envIssue) return unavailable(envIssue);
  const fileIssue = browserVerifyFileIssue(filename);
  if (fileIssue) return unavailable(fileIssue);
  if (new TextEncoder().encode(source).length > BROWSER_VERIFY_MAX_SOURCE_BYTES) {
    return unavailable("This file is too large for the in-browser compiler (256 KB limit).");
  }

  const id = nextId++;
  const started = performance.now();
  const w = getWorker();

  return new Promise<VerifyResponse>((resolve) => {
    const finish = (res: VerifyResponse, terminate = false) => {
      clearTimeout(timer);
      w.removeEventListener("message", onMessage);
      w.removeEventListener("error", onError);
      if (terminate) resetWorker();
      resolve(res);
    };
    const timer = setTimeout(() => {
      finish(
        unavailable(
          `The in-browser compiler did not finish within ${Math.round(timeoutMs / 1000)} s and was stopped.`,
          Math.round(performance.now() - started)
        ),
        true
      );
    }, timeoutMs);
    const onMessage = (event: MessageEvent<WorkerMessage>) => {
      const msg = event.data;
      if (msg.id !== id) return;
      if (msg.type === "progress") onProgress?.(STAGE_LABEL[msg.stage]);
      else if (msg.type === "fatal") finish(unavailable(msg.message), true);
      else finish(buildVerifyResponse(msg, filename));
    };
    const onError = (event: ErrorEvent) => {
      event.preventDefault?.();
      finish(
        unavailable(
          `The in-browser compiler could not start${event.message ? ` (${event.message})` : ""}.`
        ),
        true
      );
    };
    w.addEventListener("message", onMessage);
    w.addEventListener("error", onError);
    w.postMessage({ id, filename: sanitizeSketchName(filename), source });
  });
}
