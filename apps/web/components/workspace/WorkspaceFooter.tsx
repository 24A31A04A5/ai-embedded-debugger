"use client";

import { useMemo } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Database,
  HelpCircle,
  Monitor,
  Zap,
} from "lucide-react";

import { BOARD_TYPES, type BoardType } from "@/lib/api-client";
import type { SerialConnectionState } from "@/lib/serial-service";

interface WorkspaceFooterProps {
  /** Current application status - analyzing, ready, idle */
  status: "analyzing" | "ready" | "idle";
  /** Currently selected board type */
  selectedBoard?: BoardType;
  /** Serial connection state (or undefined if not connected) */
  serialConnection?: SerialConnectionState;
  /** Optional additional status message */
  statusMessage?: string;
  /** Optional additional info text */
  infoText?: string;
}

export function WorkspaceFooter({
  status,
  selectedBoard,
  serialConnection,
  statusMessage,
  infoText,
}: WorkspaceFooterProps) {
  // Get selected board details
  const boardInfo = useMemo(() => {
    if (!selectedBoard) return null;
    return BOARD_TYPES.find((b) => b.value === selectedBoard);
  }, [selectedBoard]);

  // Determine baud rate to display
  const baudRate = useMemo(() => {
    // If connected, show actual connection baud rate
    if (serialConnection?.info?.isOpen && serialConnection.info.state === "connected") {
      // Try to get baud rate from connection info if available
      const connInfo = serialConnection.info as { baudRate?: number };
      if (connInfo.baudRate) return connInfo.baudRate;
    }
    // Otherwise show default for selected board
    return boardInfo?.defaultBaudRate;
  }, [boardInfo, serialConnection]);

  // Status display logic
  const statusDisplay = useMemo(() => {
    switch (status) {
      case "analyzing":
        return {
          icon: <Clock className="h-3.5 w-3.5" />,
          text: "Analyzing",
          color: "text-warning",
        };
      case "ready":
        return {
          icon: <CheckCircle2 className="h-3.5 w-3.5" />,
          text: "Ready",
          color: "text-success",
        };
      case "idle":
      default:
        return {
          icon: <Database className="h-3.5 w-3.5" />,
          text: "Idle",
          color: "text-muted-foreground",
        };
    }
  }, [status]);

  // Connection status display
  const connectionDisplay = useMemo(() => {
    const info = serialConnection?.info;
    const state = info?.state || "disconnected";
    const isOpen = info?.isOpen || false;

    if (!isOpen || !info || state === "disconnected") {
      return {
        icon: <Zap className="h-3 w-3" />,
        text: "Disconnected",
        color: "text-muted-foreground",
      };
    }

    if (state === "connecting") {
      return {
        icon: <Clock className="h-3 w-3 animate-spin" />,
        text: "Connecting",
        color: "text-warning",
      };
    }

    if (state === "connected") {
      return {
        icon: <CheckCircle2 className="h-3 w-3" />,
        text: "Connected",
        color: "text-success",
      };
    }

    if (state === "error") {
      return {
        icon: <AlertCircle className="h-3 w-3" />,
        text: "Error",
        color: "text-destructive",
      };
    }

    return {
      icon: <Zap className="h-3 w-3" />,
      text: state.charAt(0).toUpperCase() + state.slice(1),
      color: "text-muted-foreground",
    };
  }, [serialConnection?.info]);

  // Calculate baud rate string
  const baudRateDisplay = useMemo(() => {
    if (baudRate) {
      return `${baudRate} baud`;
    }
    return "N/A";
  }, [baudRate]);

  return (
    <footer className="flex h-8 items-center justify-between gap-2 px-3 py-1.5 text-xs bg-muted/30 border-t border-border/50 text-muted-foreground">
      {/* Left: Status indicator */}
      <div className="flex items-center gap-1.5">
        <span className={statusDisplay.color}>{statusDisplay.icon}</span>
        <span className={statusDisplay.color}>{statusDisplay.text}</span>
        {statusMessage && (
          <span className="max-w-32 truncate" title={statusMessage}>
            {statusMessage}
          </span>
        )}
      </div>

      {/* Center: Selected Board indicator */}
      <div className="flex items-center gap-1.5">
        {boardInfo ? (
          <>
            <span className="hidden sm:inline">{boardInfo.icon}</span>
            <span className="hidden sm:inline max-w-24 truncate" title={boardInfo.label}>
              {boardInfo.label}
            </span>
          </>
        ) : (
          <div className="flex items-center gap-1">
            <HelpCircle className="h-3 w-3" />
            <span className="hidden sm:inline">No board selected</span>
          </div>
        )}
        <Monitor className="h-3 w-3 opacity-50" />
      </div>

      {/* Right: Connection and baud rate info */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className={connectionDisplay.color}>{connectionDisplay.icon}</span>
          <span className={connectionDisplay.color}>{connectionDisplay.text}</span>
        </div>
        <div className="flex items-center gap-1">
          <Zap className="h-3 w-3 opacity-50" />
          <span>{baudRateDisplay}</span>
        </div>
        {infoText && (
          <span className="max-w-20 truncate text-muted-foreground/70" title={infoText}>
            {infoText}
          </span>
        )}
      </div>
    </footer>
  );
}