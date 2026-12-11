"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Code,
  Copy,
  FileDown,
  Heart,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  Send,
  StopCircle,
  Terminal,
  Database,
  Activity,
  Settings,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";

import {
  type MockSerialConfig,
  MockSerialConnectionImpl,
  type MockSerialConnection,
  WebSerialConnection,
  type SerialConnection,
  type SerialConnectionState,
  ESP32_PORT_FILTERS,
  type SerialConnectionConfig,
  parseESP32CrashLog,
  type CrashAnalysis,
} from "@/lib/serial-service";

// Simple inline Label component
const Label = ({ children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
  <label className="text-xs font-medium text-muted-foreground/70 leading-none" {...props}>
    {children}
  </label>
);

// Simple inline toast hook replacement
const useToast = () => {
  const [toast, setToast] = useState<{
    title: string;
    description: string;
    open: boolean;
  }>({ title: "", description: "", open: false });

  const toastFn = useCallback(
    ({ title, description }: { title: string; description?: string }) => {
      setToast({ title, description: description || "", open: true });
      window.setTimeout(() => {
        setToast((t) => ({ ...t, open: false }));
      }, 3000);
    },
    []
  );

  return { toast, toastFn };
};

interface SerialMonitorProps {
  value?: string;
  onChange?: (v: string) => void;
  onDataSource?: (source: SerialLogSource) => void;
  isMockMode?: boolean;
  deviceType?: string;
  crashScenario?: "watchdog" | "brownout" | "panic" | "stack_overflow" | "none";
  className?: string;
}

export type SerialLogSource = "simulator" | "physical" | "imported";

export function SerialMonitor({
  value,
  onChange,
  onDataSource,
  isMockMode: initialMockMode = true,
  deviceType = "esp32",
  crashScenario = "none",
  className = "",
}: SerialMonitorProps) {
  const [isMockMode, setIsMockMode] = useState(initialMockMode);
  const [connection, setConnection] = useState<MockSerialConnection | SerialConnection | null>(null);
  const [portInfo, setPortInfo] = useState<string>("Not connected");
  const [isListening, setIsListening] = useState(false);
  const [baudRate, setBaudRate] = useState(115200);
  const [outputRate, setOutputRate] = useState(10);
  const [isPaused, setIsPaused] = useState(false);
  const [txInput, setTxInput] = useState("");
  const [lineEnding, setLineEnding] = useState<"LF" | "CR" | "CRLF" | "NONE">("LF");
  const [showCrashAnalysis, setShowCrashAnalysis] = useState(false);
  const [crashAnalysis, setCrashAnalysis] = useState<CrashAnalysis | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [logs, setLogs] = useState(value ?? "");
  const { toastFn } = useToast();

  const serialRef = useRef<MockSerialConnection | SerialConnection | null>(null);
  const bufferRef = useRef<string>(value ?? "");
  const outputRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const isPausedRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onDataSourceRef = useRef(onDataSource);
  const sourceRef = useRef<SerialLogSource>(initialMockMode ? "simulator" : "physical");
  const visibleLogs = value ?? logs;
  onChangeRef.current = onChange;
  onDataSourceRef.current = onDataSource;
  sourceRef.current = isMockMode ? "simulator" : "physical";
  isPausedRef.current = isPaused;
  const lineCount = visibleLogs
    ? visibleLogs.split(/\r\n|\r|\n/).length - (/\r?\n$/.test(visibleLogs) ? 1 : 0)
    : 0;

  useEffect(() => {
    if (value === undefined || value === bufferRef.current) return;
    bufferRef.current = value;
    setLogs(value);
  }, [value]);

  useEffect(() => {
    const output = outputRef.current;
    if (output && shouldAutoScrollRef.current) {
      output.scrollTop = output.scrollHeight;
    }
  }, [logs]);

  const appendData = useCallback((data: Uint8Array) => {
    if (isPausedRef.current) return;
    const nextLogs = bufferRef.current + new TextDecoder().decode(data);
    bufferRef.current = nextLogs;
    setLogs(nextLogs);
    onChangeRef.current?.(nextLogs);
    onDataSourceRef.current?.(sourceRef.current);
  }, []);

  // Initialize mock connection on mount (if in mock mode)
  useEffect(() => {
    if (!isMockMode) return;

    const mockConfig: MockSerialConfig = {
      deviceType: deviceType as MockSerialConfig["deviceType"],
      crashScenario,
      outputRate,
      includeBanner: true,
    };

    const mockConnection = MockSerialConnectionImpl.getInstance(mockConfig);

    const unsubscribeStateChange = mockConnection.onStateChange((state: SerialConnectionState) => {
      setIsListening((current) =>
        current === state.isListening ? current : state.isListening
      );
      if (!state.info?.isOpen) {
        setPortInfo((current) =>
          current === "Not connected" ? current : "Not connected"
        );
      } else {
        const info = state.info;
        const nextPortInfo = `Simulated ${info.manufacturer || deviceType.toUpperCase()} ${info.product || "Device"}`;
        setPortInfo((current) =>
          current === nextPortInfo ? current : nextPortInfo
        );
      }
    });

    mockConnection.onRawData = (data: Uint8Array) => {
      appendData(data);
      const event = new CustomEvent("serialDataReceived");
      window.dispatchEvent(event);
    };

    mockConnection.onError = (err: Error) => {
      setConnectionError(err.message);
      toastFn({
        title: "Connection Error",
        description: err.message,
      });
    };

    serialRef.current = mockConnection;
    setConnection(mockConnection);
    mockConnection.start();

    return () => {
      unsubscribeStateChange();
      if (serialRef.current === mockConnection) {
        serialRef.current = null;
        mockConnection.disconnect();
      }
    };
  }, [appendData, isMockMode, deviceType, crashScenario, outputRate, toastFn]);

  useEffect(() => {
    if (isMockMode) return;

    return () => {
      const activeConnection = serialRef.current;
      if (!activeConnection) return;

      serialRef.current = null;
      void activeConnection.disconnect();
    };
  }, [isMockMode]);

  // Connect to real serial port (browser-only)
  const handleConnect = async () => {
    setConnectionError(null);
    if (!("serial" in navigator)) {
      setConnectionError("Web Serial API not supported in this browser");
      toastFn({
        title: "Not Supported",
        description: "Web Serial API is not available in your browser. Use Chrome, Edge, or Opera.",
      });
      return;
    }

    try {
      const previousConnection = serialRef.current;
      if (previousConnection) {
        serialRef.current = null;
        await previousConnection.disconnect();
      }

      const config: SerialConnectionConfig = {
        baudRate,
        dataBits: 8,
        parity: "none",
        stopBits: 1,
        xOnXOff: false,
        filters: ESP32_PORT_FILTERS,
      };

      const conn = new WebSerialConnection();

      conn.onRawData = (data: Uint8Array) => {
        appendData(data);
        const event = new CustomEvent("serialDataReceived");
        window.dispatchEvent(event);
      };

      const stateUnsubscribe = conn.onStateChange((state: SerialConnectionState) => {
        setIsListening(state.isListening);
        const info = state.info;
        if (info?.isOpen) {
          setPortInfo(
            `${info.manufacturer || ""} ${info.product || "Serial device"}${info.serialNumber ? ` · ${info.serialNumber}` : ""}`
          );
        } else {
          setPortInfo("Not connected");
        }
      });

      conn.onError = (err: Error) => {
        setConnectionError(err.message);
        toastFn({
          title: "Connection Error",
          description: err.message,
        });
      };

      await conn.connect(config);

      const info = conn.getState().info;
      if (info?.isOpen) {
        setPortInfo(
          `${info.manufacturer || ""} ${info.product || "Serial device"}${info.serialNumber ? ` · ${info.serialNumber}` : ""}`
        );
      }

      serialRef.current = conn;
      setConnection(conn);
      setIsListening(true);

      return () => {
        stateUnsubscribe();
      };
    } catch (err) {
      setConnectionError((err as Error).message);
      toastFn({
        title: "Connection Failed",
        description: (err as Error).message,
      });
    }
  };

  const handleDisconnect = async () => {
    const activeConnection = serialRef.current;
    serialRef.current = null;
    if (activeConnection) {
      await activeConnection.disconnect();
    }
    setConnection(null);
    setIsListening(false);
    setPortInfo("Not connected");
  };

  const handleSourceModeChange = (mode: string) => {
    const nextIsMockMode = mode === "simulator";
    if (nextIsMockMode === isMockMode) return;

    if (!isMockMode && serialRef.current) {
      const activeConnection = serialRef.current;
      serialRef.current = null;
      void activeConnection.disconnect();
    }

    setConnection(null);
    setIsListening(false);
    setPortInfo("Not connected");
    setIsMockMode(nextIsMockMode);
  };

  // For mock mode, use start/stop; for real serial, connection is always "listening"
  const handleStart = () => {
    if (serialRef.current && isMockMode) {
      (serialRef.current as MockSerialConnection).start();
      setIsListening(true);
    }
  };

  const handleStop = () => {
    if (serialRef.current && isMockMode) {
      (serialRef.current as MockSerialConnection).stop();
      setIsListening(false);
    }
  };

  const handleClear = () => {
    bufferRef.current = "";
    setLogs("");
    onChangeRef.current?.("");
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(visibleLogs);
    toastFn({
      title: "Copied",
      description: "Serial logs copied to clipboard",
    });
  };

  const handleDownload = () => {
    const blob = new Blob([visibleLogs], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `serial-logs-${new Date().toISOString().split("T")[0]}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleTriggerCrash = () => {
    if (serialRef.current && isMockMode) {
      (serialRef.current as MockSerialConnection).triggerCrash("panic");
    }
  };

  const handleTogglePause = () => {
    const nextPaused = !isPaused;
    setIsPaused(nextPaused);
    if (serialRef.current && isMockMode) {
      const mockConn = serialRef.current as MockSerialConnection;
      if (nextPaused) {
        mockConn.pause();
      } else {
        mockConn.resume();
      }
    }
  };

  const handleSendTx = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!txInput) return;
    if (isMockMode || !serialRef.current || !isListening) {
      toastFn({
        title: "No physical device connected",
        description: "Connect a real Web Serial device to transmit data.",
      });
      return;
    }

    const suffix =
      lineEnding === "LF"
        ? "\n"
        : lineEnding === "CR"
          ? "\r"
          : lineEnding === "CRLF"
            ? "\r\n"
            : "";

    try {
      await serialRef.current.write(`${txInput}${suffix}`);
      const nextLogs = `${bufferRef.current}> ${txInput}\n`;
      bufferRef.current = nextLogs;
      setLogs(nextLogs);
      onChangeRef.current?.(nextLogs);
      setTxInput("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to send data to device";
      toastFn({
        title: "Send Failed",
        description: message,
      });
    }
  };

  const handleAnalyzeCrash = () => {
    const analysis = parseESP32CrashLog(visibleLogs);
    if (analysis) {
      setCrashAnalysis(analysis);
      setShowCrashAnalysis(true);
    } else {
      toastFn({
        title: "No crash found",
        description: "Paste a crash log first",
      });
    }
  };

  return (
    <div className={`flex h-full min-h-0 flex-col ${className}`}>
      {/* Premium Connection Header */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2 bg-muted/30 border-b border-border/50">
        {/* Device Info Section */}
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-foreground shrink-0" />
            <span className="text-xs font-semibold text-foreground font-mono tracking-wider">
              SERIAL MONITOR
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            <span className="min-w-0 break-words font-medium text-foreground">{portInfo}</span>
            <Badge
              variant="outline"
              data-testid="serial-connection-mode"
              className="text-[11px] px-2 py-0 h-5 font-mono"
            >
              {isMockMode ? "Simulated" : "Web Serial"}
            </Badge>
            <Badge variant="outline" className="text-[11px] px-2 py-0 h-5 font-mono">
              {isListening ? (isPaused ? "Paused" : "Active") : "Idle"}
            </Badge>
          </div>
        </div>

        {/* Configuration Section */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-1.5">
            <Database className="h-3.5 w-3.5 text-muted-foreground" />
            <Label htmlFor="baud-rate" className="text-xs text-muted-foreground">Baud:</Label>
            <Input
              id="baud-rate"
              type="number"
              value={baudRate}
              onChange={(e) => setBaudRate(Number(e.target.value))}
              className="w-24 h-7 px-2 font-mono text-xs text-left"
              disabled={isListening || (!isMockMode && !!connection)}
            />
            <span className="text-xs text-muted-foreground">bps</span>
          </div>

          <div className="flex items-center gap-1.5">
            <Label htmlFor="serial-source-mode">Source:</Label>
            <select
              id="serial-source-mode"
              aria-label="Serial source mode"
              value={isMockMode ? "simulator" : "physical"}
              onChange={(event) => handleSourceModeChange(event.target.value)}
              className="h-7 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="simulator">Simulator</option>
              <option value="physical">Physical Web Serial</option>
            </select>
          </div>

          {isMockMode && (
            <div className="flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-muted-foreground" />
              <Label htmlFor="output-rate" className="text-xs text-muted-foreground">Rate:</Label>
              <Input
                id="output-rate"
                type="number"
                value={outputRate}
                onChange={(e) => setOutputRate(Number(e.target.value))}
                className="w-16 h-7 px-2 font-mono text-xs text-left"
              />
              <span className="text-xs text-muted-foreground">msg/s</span>
            </div>
          )}
        </div>

        {/* Connection Action Buttons */}
        <div className="flex items-center gap-1.5">
          {!isMockMode && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={isListening ? handleDisconnect : handleConnect}
                  className="h-7 px-3 text-xs font-mono"
                >
                  {isListening ? (
                    <>
                      <X className="h-3 w-3 mr-1" />
                      Disconnect
                    </>
                  ) : (
                    <>
                      <Activity className="h-3 w-3 mr-1" />
                      {connection ? "Reconnect" : "Connect Device"}
                    </>
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {isListening
                  ? "Disconnect from serial device"
                  : "Connect to serial device via Web Serial API"}
              </TooltipContent>
            </Tooltip>
          )}

          {isMockMode && isListening && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleStop}
                  className="h-7 px-2 text-xs font-mono hover:bg-accent/50"
                >
                  <StopCircle className="h-3 w-3 mr-1" />
                  Stop
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Stop streaming data</TooltipContent>
            </Tooltip>
          )}

          {isMockMode && !isListening && connection && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleStart}
                  className="h-7 px-2 text-xs font-mono hover:bg-accent/50"
                >
                  <PlayCircle className="h-3 w-3 mr-1" />
                  Start
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Start streaming data</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Premium Action Toolbar */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-1.5 bg-muted/20 border-b border-border/40">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleTogglePause}
              className="h-7 px-2.5 text-xs font-mono hover:bg-accent/50"
              disabled={!isListening && !isPaused}
            >
              {isPaused ? (
                <>
                  <Play className="h-3 w-3 mr-1" />
                  Resume
                </>
              ) : (
                <>
                  <Pause className="h-3 w-3 mr-1" />
                  Pause
                </>
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {isPaused ? "Resume RX stream output" : "Pause RX stream output"}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleClear}
              className="h-7 px-2.5 text-xs font-mono hover:bg-accent/50"
              disabled={!visibleLogs}
            >
              <RotateCcw className="h-3 w-3 mr-1" />
              Clear
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Clear all output (Ctrl+L)</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleCopy}
              className="h-7 px-2.5 text-xs font-mono hover:bg-accent/50"
              disabled={!visibleLogs}
            >
              <Copy className="h-3 w-3 mr-1" />
              Copy
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Copy output to clipboard (Ctrl+C)</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleDownload}
              className="h-7 px-2.5 text-xs font-mono hover:bg-accent/50"
              disabled={!visibleLogs}
            >
              <FileDown className="h-3 w-3 mr-1" />
              Save
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Download output as .txt file</TooltipContent>
        </Tooltip>

        <div className="flex-1" />

        {isMockMode && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                onClick={handleTriggerCrash}
                className="h-7 px-2.5 text-xs font-mono hover:bg-accent/50"
                title="Simulate crash for testing"
              >
                <Badge variant="destructive" className="h-4 px-1.5 text-xs flex items-center gap-1">
                  <Heart className="h-3 w-3 text-destructive" />
                  <span>Crash</span>
                </Badge>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Trigger crash scenario for testing</TooltipContent>
          </Tooltip>
        )}

        {visibleLogs && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                onClick={handleAnalyzeCrash}
                className="h-7 px-2.5 text-xs font-mono hover:bg-accent/50"
                title="Analyze crash log"
              >
                <Code className="h-3 w-3 mr-1" />
                <Badge variant="ai" className="h-4 px-1.5 text-xs flex items-center gap-1">
                  <Settings className="h-3 w-3" />
                  <span>Analyze</span>
                </Badge>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Analyze crash log with AI</TooltipContent>
          </Tooltip>
        )}
        <span
          aria-label={`${lineCount} log lines`}
          className="px-1 text-[11px] font-mono text-muted-foreground"
        >
          {lineCount} lines
        </span>
      </div>

      {/* RX Stream Origin Banner */}
      <div className="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/15 px-3 py-1 text-[11px] font-mono text-muted-foreground">
        <span>
          {isMockMode
            ? "RX Stream: Simulated ESP32 output (no physical hardware connected)"
            : isListening
              ? `RX Stream: Physical hardware via Web Serial (${portInfo})`
              : "RX Stream: Physical Web Serial disconnected — click Connect Device"}
        </span>
        {isPaused && (
          <Badge variant="outline" className="h-4 px-1.5 font-mono text-[10px]">
            RX Paused
          </Badge>
        )}
      </div>

      {/* Main Output Area */}
      <div
        ref={outputRef}
        role="log"
        aria-label="Serial log output"
        aria-live="off"
        onScroll={(event) => {
          const output = event.currentTarget;
          shouldAutoScrollRef.current =
            output.scrollHeight - output.clientHeight - output.scrollTop <= 24;
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background px-3 py-2 text-foreground"
      >
        <pre className="min-h-full whitespace-pre-wrap break-words font-mono text-xs leading-5">
          {visibleLogs}
        </pre>
      </div>

      {/* TX Send Bar */}
      <form
        onSubmit={handleSendTx}
        className="flex shrink-0 items-center gap-2 border-t border-border/50 bg-muted/20 px-3 py-1.5"
      >
        <span className="font-mono text-[11px] font-medium text-muted-foreground">TX:</span>
        <Input
          type="text"
          value={txInput}
          onChange={(e) => setTxInput(e.target.value)}
          placeholder={
            isMockMode
              ? "Switch Source to Physical Web Serial and connect a device to transmit (TX)..."
              : isListening
                ? "Type command to send to physical device..."
                : "Connect a physical Web Serial device to transmit..."
          }
          aria-label="Serial TX input"
          disabled={isMockMode || !isListening}
          className="h-7 flex-1 bg-background font-mono text-xs"
        />
        <select
          value={lineEnding}
          onChange={(e) => setLineEnding(e.target.value as "LF" | "CR" | "CRLF" | "NONE")}
          aria-label="TX line ending"
          disabled={isMockMode || !isListening}
          className="h-7 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground disabled:opacity-50"
        >
          <option value="LF">LF</option>
          <option value="CR">CR</option>
          <option value="CRLF">CRLF</option>
          <option value="NONE">None</option>
        </select>
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={isMockMode || !isListening || !txInput}
          className="h-7 gap-1.5 px-2.5 text-xs"
        >
          <Send className="h-3 w-3" />
          <span>Send</span>
        </Button>
      </form>

      {/* Crash Analysis Modal */}
      {showCrashAnalysis && crashAnalysis && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
             onClick={() => setShowCrashAnalysis(false)}>
          <Card className="max-w-2xl w-full max-h-[90vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}>
            <CardHeader>
              <CardTitle>ESP32 Crash Analysis</CardTitle>
            </CardHeader>
            <CardContent className="flex-1 overflow-auto">
              <div className="space-y-3">
                <div>
                  <h4 className="font-medium text-sm">Crash Type</h4>
                  <p className="text-sm text-muted-foreground">{crashAnalysis.type.replace("_", " ").toUpperCase()}</p>
                </div>

                <div>
                  <h4 className="font-medium text-sm">Likely Cause</h4>
                  <p className="text-sm">{crashAnalysis.likelyCause}</p>
                </div>

                {crashAnalysis.reason && (
                  <div>
                    <h4 className="font-medium text-sm">Reason</h4>
                    <p className="text-sm text-muted-foreground">{crashAnalysis.reason}</p>
                  </div>
                )}

                {crashAnalysis.suggestedActions && crashAnalysis.suggestedActions.length > 0 && (
                  <div>
                    <h4 className="font-medium text-sm">Suggested Actions</h4>
                    <ul className="text-sm list-disc list-inside text-muted-foreground">
                      {crashAnalysis.suggestedActions.map((action, i) => (
                        <li key={i}>{action}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {crashAnalysis.registers && (
                  <div>
                    <h4 className="font-medium text-sm">Registers</h4>
                    <pre className="text-xs bg-muted/30 p-2 rounded">
                      {JSON.stringify(crashAnalysis.registers, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            </CardContent>
            <div className="p-3 border-t border-border/30">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowCrashAnalysis(false)}
              >
                Close
              </Button>
            </div>
          </Card>
        </div>
      )}

      {connectionError && (
        <div className="fixed top-4 right-4 z-[100] p-4 w-full max-w-sm">
          <Card className="bg-destructive text-destructive-foreground border-destructive shadow-lg">
            <CardHeader>
              <CardTitle>Error</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm">{connectionError}</p>
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={() => setConnectionError(null)}
              >
                Dismiss
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}