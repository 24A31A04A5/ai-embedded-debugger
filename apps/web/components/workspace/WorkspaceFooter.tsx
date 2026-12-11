"use client";

import { useMemo } from "react";
import { Circle } from "lucide-react";

import { BOARD_TYPES, type BoardType } from "@/lib/api-client";
import type { SerialConnectionState } from "@/lib/serial-service";

export type SaveState = "idle" | "saving" | "saved" | "unsaved" | "error";

interface WorkspaceFooterProps {
  status: "analyzing" | "ready" | "idle";
  selectedBoard?: BoardType;
  serialConnection?: SerialConnectionState;
  statusMessage?: string;
  infoText?: string;
  projectName?: string;
  filename?: string;
  isDirty?: boolean;
  saveStatus?: SaveState;
}

export function WorkspaceFooter({
  status,
  selectedBoard,
  serialConnection,
  statusMessage,
  projectName,
  filename,
  isDirty = false,
  saveStatus = "idle",
}: WorkspaceFooterProps) {
  const boardInfo = useMemo(
    () => (selectedBoard ? BOARD_TYPES.find((board) => board.value === selectedBoard) : null),
    [selectedBoard]
  );

  const connection = useMemo(() => {
    const info = serialConnection?.info;
    const state = info?.state || "disconnected";
    if (info?.isOpen && state === "connected") {
      return { text: "Connected", tone: "text-foreground" };
    }
    if (state === "connecting") return { text: "Connecting", tone: "text-muted-foreground" };
    if (state === "error") return { text: "Connection error", tone: "text-destructive" };
    return { text: "Disconnected", tone: "text-muted-foreground" };
  }, [serialConnection?.info]);

  const port = useMemo(() => {
    const info = serialConnection?.info;
    if (!info?.isOpen || info.state === "disconnected") return "No port";
    return info.product || info.manufacturer || info.path || "Web Serial";
  }, [serialConnection?.info]);

  const baud = serialConnection?.info?.isOpen ? serialConnection.info.baudRate : undefined;
  const statusText =
    status === "analyzing" ? "Analyzing" : status === "ready" ? "Diagnosis ready" : "Idle";
  const effectiveSaveLabel =
    saveStatus === "saving"
      ? "Saving..."
      : saveStatus === "error"
        ? "Save Failed"
        : isDirty || saveStatus === "unsaved"
          ? "Unsaved"
          : saveStatus === "saved"
            ? "Saved"
            : null;
  const saveTone =
    saveStatus === "error"
      ? "text-destructive"
      : isDirty || saveStatus === "unsaved"
        ? "text-foreground"
        : "text-muted-foreground";

  return (
    <footer className="flex h-7 shrink-0 items-center gap-3 border-t border-border bg-muted/40 px-3 font-mono text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5 text-foreground">
        <Circle className="h-2 w-2 fill-current" />
        {statusText}
      </span>
      {projectName && (
        <span
          className="hidden max-w-52 truncate md:inline"
          title={filename ? `${projectName} / ${filename}` : projectName}
        >
          {filename ? `${projectName} / ${filename}` : projectName}
        </span>
      )}
      {effectiveSaveLabel && (
        <span className={saveTone} aria-label="Save status">
          {effectiveSaveLabel}
        </span>
      )}
      {statusMessage && (
        <span className="max-w-40 truncate" title={statusMessage}>
          {statusMessage}
        </span>
      )}
      <span className="hidden sm:inline">
        {boardInfo ? boardInfo.label : "No board selected"}
      </span>
      <span className="ml-auto inline-flex items-center gap-3">
        <span>
          {port}
          {baud ? ` · ${baud}` : ""}
        </span>
        <span className={connection.tone}>{connection.text}</span>
      </span>
    </footer>
  );
}
