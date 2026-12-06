"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Code,
  Copy,
  FileDown,
  Heart,
  PlayCircle,
  RotateCcw,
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
import { CodeEditor } from "@/components/CodeEditor";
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
  onChange?: (v: string) => void;
  isMockMode?: boolean;
  deviceType?: string;
  crashScenario?: "watchdog" | "brownout" | "panic" | "stack_overflow" | "none";
  className?: string;
}

export function SerialMonitor({
  onChange,
  isMockMode = true,
  deviceType = "esp32",
  crashScenario = "none",
  className = "",
}: SerialMonitorProps) {
  const [connection, setConnection] = useState<MockSerialConnection | SerialConnection | null>(null);
  const [portInfo, setPortInfo] = useState<string>("Not connected");
  const [isListening, setIsListening] = useState(false);
  const [baudRate, setBaudRate] = useState(115200);
  const [outputRate, setOutputRate] = useState(10);
  const [showCrashAnalysis, setShowCrashAnalysis] = useState(false);
  const [crashAnalysis, setCrashAnalysis] = useState<CrashAnalysis | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const { toastFn } = useToast();

  const serialRef = useRef<MockSerialConnection | SerialConnection | null>(null);
  const bufferRef = useRef<string>("");
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Initialize mock connection on mount (if in mock mode)
  useEffect(() => {
    if (!isMockMode) return;

    const mockConfig: MockSerialConfig = {
      deviceType: deviceType as MockSerialConfig["deviceType"],
      crashScenario,
      outputRate,
      includeBanner: true,
    };

    const mockConnection = new MockSerialConnectionImpl(mockConfig);

    mockConnection.onRawData = (data: Uint8Array) => {
      bufferRef.current += new TextDecoder().decode(data);
      onChangeRef.current?.(bufferRef.current);

      const event = new CustomEvent("serialDataReceived");
      window.dispatchEvent(event);
    };

    mockConnection.onStateChange = (state) => {
      setIsListening((current) =>
        current === state.isListening ? current : state.isListening
      );
      if (!state.info?.isOpen) {
        setPortInfo((current) =>
          current === "Not connected" ? current : "Not connected"
        );
      } else {
        const info = state.info;
        const nextPortInfo = `${info.manufacturer || "Espressif"} ${info.product || "Unknown Device"} (${info.path || "Port"})`;
        setPortInfo((current) =>
          current === nextPortInfo ? current : nextPortInfo
        );
      }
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
      mockConnection.onRawData = () => {};
      mockConnection.onStateChange = () => {};
      mockConnection.onError = () => {};
      if (serialRef.current === mockConnection) {
        serialRef.current = null;
      }
      void mockConnection.disconnect();
    };
  }, [isMockMode, deviceType, crashScenario, outputRate, toastFn]);

  useEffect(() => {
    if (isMockMode) return;

    return () => {
      const activeConnection = serialRef.current;
      if (!activeConnection) return;

      serialRef.current = null;
      activeConnection.onRawData = () => {};
      activeConnection.onStateChange = () => {};
      activeConnection.onError = () => {};
      void activeConnection.disconnect();
    };
  }, [isMockMode]);

  // Connect to real serial port (browser-only)
  const handleConnect = async () => {
    if (!navigator.serial) {
      setConnectionError("Web Serial API not supported in this browser");
      toastFn({
        title: "Not Supported",
        description: "Web Serial API is not available in your browser. Use Chrome, Edge, or Opera.",
      });
      return;
    }

    try {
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
        const decoded = new TextDecoder().decode(data);
        bufferRef.current += decoded;
        onChangeRef.current?.(bufferRef.current);

        const event = new CustomEvent("serialDataReceived");
        window.dispatchEvent(event);
      };

      conn.onStateChange = (state) => {
        setIsListening(state.isListening);
        const info = state.info;
        if (info) {
          setPortInfo(`${info.manufacturer || ""} ${info.product || "Unknown Device"} (${info.serialNumber || info.product || "Port"})`);
        } else {
          setPortInfo("Not connected");
        }
      };

      conn.onError = (err: Error) => {
        setConnectionError(err.message);
        toastFn({
          title: "Connection Error",
          description: err.message,
        });
      };

      await conn.connect(config);

      const info = conn.getState().info;
      if (info) {
        setPortInfo(`${info.manufacturer || ""} ${info.product || "Unknown Device"} (${info.serialNumber || "Port"})`);
      }

      serialRef.current = conn;
      setConnection(conn);
      setIsListening(true);
    } catch (err) {
      setConnectionError((err as Error).message);
      toastFn({
        title: "Connection Failed",
        description: (err as Error).message,
      });
    }
  };

  const handleDisconnect = async () => {
    if (serialRef.current) {
      await serialRef.current.disconnect();
    }
    serialRef.current = null;
    setConnection(null);
    setIsListening(false);
    setPortInfo("Not connected");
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
    if (onChange) {
      onChange("");
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(bufferRef.current);
    toastFn({
      title: "Copied",
      description: "Serial logs copied to clipboard",
    });
  };

  const handleDownload = () => {
    const blob = new Blob([bufferRef.current], { type: "text/plain" });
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

  const handleAnalyzeCrash = () => {
    const analysis = parseESP32CrashLog(bufferRef.current);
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
    <div className={`flex flex-col h-full ${className}`}>
      {/* Premium Connection Header */}
      <div className="flex items-center justify-between p-3 bg-muted/30 border-b border-border/30">
        {/* Device Info Section */}
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[var(--accent-purple)] shrink-0" />
            <span className="text-xs font-semibold text-foreground font-mono tracking-wider">
              SERIAL MONITOR
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground/70">
            <span className="font-medium text-foreground">{portInfo}</span>
            <Badge variant="outline" className="text-xs px-2 py-0 h-5 font-mono">
              {isListening ? "Active" : "Idle"}
            </Badge>
          </div>
        </div>

        {/* Configuration Section */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <Database className="h-3 w-3 text-muted-foreground/60" />
            <Label htmlFor="baud-rate" className="text-xs text-muted-foreground/70">Baud:</Label>
            <Input
              id="baud-rate"
              type="number"
              value={baudRate}
              onChange={(e) => setBaudRate(Number(e.target.value))}
              className="w-16 h-6 text-xs text-center"
              disabled={isListening || (!isMockMode && !!connection)}
            />
            <span className="text-xs text-muted-foreground/60">bps</span>
          </div>

          {isMockMode && (
            <div className="flex items-center gap-1.5">
              <Activity className="h-3 w-3 text-muted-foreground/60" />
              <Label htmlFor="output-rate" className="text-xs text-muted-foreground/70">Rate:</Label>
              <Input
                id="output-rate"
                type="number"
                value={outputRate}
                onChange={(e) => setOutputRate(Number(e.target.value))}
                className="w-12 h-6 text-xs text-center"
              />
              <span className="text-xs text-muted-foreground/60">msg/s</span>
            </div>
          )}
        </div>

        {/* Connection Action Buttons */}
        <div className="flex items-center gap-1.5">
          {!isMockMode && (
            <>
              {!isListening ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={connection ? handleDisconnect : handleConnect}
                      className="h-7 px-3 text-xs font-mono"
                    >
                      {connection ? (
                        <>
                          <X className="h-3 w-3 mr-1" />
                          Disconnect
                        </>
                      ) : (
                        <>
                          <Activity className="h-3 w-3 mr-1" />
                          Connect Device
                        </>
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {connection ? "Disconnect from serial device" : "Connect to serial device via Web Serial API"}
                  </TooltipContent>
                </Tooltip>
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleDisconnect}
                      className="h-7 px-3 text-xs font-mono"
                    >
                      <X className="h-3 w-3 mr-1" />
                      Disconnect
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Disconnect from serial device</TooltipContent>
                </Tooltip>
              )}
            </>
          )}

          {isListening && (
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

          {!isListening && connection && (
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
      <div className="flex items-center gap-1.5 p-2 bg-muted/20 border-b border-border/30">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleClear}
              className="h-7 px-2.5 text-xs font-mono hover:bg-accent/50"
              disabled={!bufferRef.current}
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
              disabled={!bufferRef.current}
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
              disabled={!bufferRef.current}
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
                  <Heart className="h-3 w-3 text-red-500" />
                  <span>Crash</span>
                </Badge>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Trigger crash scenario for testing</TooltipContent>
          </Tooltip>
        )}

        {bufferRef.current && (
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
      </div>

      {/* Main Output Area */}
      <div className="flex-1 overflow-hidden">
        <CodeEditor
          value={bufferRef.current}
          onChange={() => {}}
          language="text"
        />
      </div>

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

      {connectionError && !connectionError.includes("API not supported") && (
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