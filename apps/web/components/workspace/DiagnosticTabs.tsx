"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileDown,
  FileTerminal,
  RotateCcw,
  Terminal,
  Wifi,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CodeEditor } from "@/components/CodeEditor";
import {
  SerialMonitor,
  type SerialLogSource,
} from "@/components/serial/SerialMonitor";
import type { VerifyDiagnostic } from "@/lib/api-client";
import { parseBacktrace } from "@/lib/serial-service";

interface DiagnosticTabsProps {
  compilerOutput: string;
  onCompilerChange: (v: string) => void;
  verifyDiagnostics?: VerifyDiagnostic[];
  verifySummary?: string | null;
  /** Shown when the last Verify ran the open-source compiler in the browser. */
  verifyRanInBrowser?: boolean;
  serialLogs: string;
  onSerialChange: (v: string) => void;
  serialLogSources?: SerialLogSource[];
  onSerialLogSourcesChange?: (sources: SerialLogSource[]) => void;
  includeSerialLogsInAnalysis?: boolean;
  onIncludeSerialLogsInAnalysisChange?: (include: boolean) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  activeTab?: DiagnosticTab;
  onActiveTabChange?: (tab: DiagnosticTab) => void;
  className?: string;
}

export type DiagnosticTab = "compiler" | "serial" | "monitor";

export function DiagnosticTabs({
  compilerOutput,
  onCompilerChange,
  verifyDiagnostics = [],
  verifySummary = null,
  verifyRanInBrowser = false,
  serialLogs,
  onSerialChange,
  serialLogSources = [],
  onSerialLogSourcesChange,
  includeSerialLogsInAnalysis = false,
  onIncludeSerialLogsInAnalysisChange,
  isCollapsed,
  onToggleCollapse,
  activeTab: controlledActiveTab,
  onActiveTabChange,
  className = "",
}: DiagnosticTabsProps) {
  const [uncontrolledActiveTab, setUncontrolledActiveTab] =
    useState<DiagnosticTab>("compiler");
  const activeTab = controlledActiveTab ?? uncontrolledActiveTab;
  const [cleared, setCleared] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  const compilerLines = compilerOutput ? compilerOutput.split("\n").length : 0;
  const serialLines = serialLogs ? serialLogs.split("\n").length : 0;
  const backtrace = useMemo(() => parseBacktrace(serialLogs), [serialLogs]);
  const sourceLabels = serialLogSources.length
    ? serialLogSources.map((source) => {
        if (source === "simulator") return "Simulator";
        if (source === "physical") return "Physical Web Serial";
        return "Imported / unknown";
      })
    : serialLogs
      ? ["Origin not recorded"]
      : [];

  const handleClearCurrent = () => {
    if (activeTab === "compiler") {
      onCompilerChange("");
    } else {
      onSerialChange("");
      onSerialLogSourcesChange?.([]);
    }
    setCleared(true);
    setTimeout(() => setCleared(false), 1500);
  };

  const handleSerialEditorChange = (value: string) => {
    onSerialChange(value);
    onSerialLogSourcesChange?.(value ? ["imported"] : []);
  };

  const handleSerialMonitorChange = (value: string) => {
    onSerialChange(value);
    if (!value) onSerialLogSourcesChange?.([]);
  };

  const handleCopySerialLogs = async () => {
    try {
      await navigator.clipboard.writeText(serialLogs);
      setCopied(true);
      setCopyError(null);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      console.error("Failed to copy serial logs", error);
      setCopyError("Could not copy serial logs.");
    }
  };

  const handleSaveSerialLogs = () => {
    const blob = new Blob([serialLogs], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `serial-logs-${new Date().toISOString().split("T")[0]}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const handleTabChange = (value: string) => {
    if (value !== "compiler" && value !== "serial" && value !== "monitor") return;
    setUncontrolledActiveTab(value);
    onActiveTabChange?.(value);
  };

  const hasCurrentContent =
    activeTab === "compiler"
      ? Boolean(compilerOutput)
      : Boolean(serialLogs);

  return (
    <div id="workspace-diagnostics" className={`flex min-h-0 flex-col bg-background border-t border-border/60 overflow-hidden transition-all duration-200 ${className}`}>
      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        className="flex h-full min-h-0 flex-1 flex-col overflow-hidden"
      >
        {/* Diagnostic Bar Header */}
        <div className="flex items-center justify-between px-3 py-1.5 bg-muted/40 border-b border-border/50 shrink-0">
          <div className="flex items-center gap-2">
            <TabsList className="h-7 max-md:h-11 bg-muted p-0.5 border border-border/60 rounded-md">
              <TabsTrigger
                value="compiler"
                aria-label="Compiler output"
                className="h-6 max-md:h-10 max-md:min-w-11 px-2.5 text-xs gap-1.5 data-[state=active]:bg-accent/15 data-[state=active]:text-foreground data-[state=active]:border-accent/30 font-medium transition-all duration-150"
              >
                <FileTerminal className="h-3 w-3" />
                <span className="hidden sm:inline">Console</span>
                {compilerLines > 0 && (
                  <span className="ml-1 rounded bg-accent/60 px-1 text-[9px] font-mono text-muted-foreground">
                    {compilerLines}
                  </span>
                )}
              </TabsTrigger>

              <TabsTrigger
                value="serial"
                aria-label="Serial and UART logs"
                className="h-6 max-md:h-10 max-md:min-w-11 px-2.5 text-xs gap-1.5 data-[state=active]:bg-accent/15 data-[state=active]:text-foreground data-[state=active]:border-accent/30 font-medium transition-all duration-150"
              >
                <Terminal className="h-3 w-3" />
                <span className="hidden sm:inline">Logs</span>
                {serialLines > 0 && (
                  <span className="ml-1 rounded bg-accent/60 px-1 text-[9px] font-mono text-muted-foreground">
                    {serialLines}
                  </span>
                )}
              </TabsTrigger>

              <TabsTrigger
                value="monitor"
                aria-label="Live serial monitor"
                className="h-6 max-md:h-10 max-md:min-w-11 px-2.5 text-xs gap-1.5 data-[state=active]:bg-accent/15 data-[state=active]:text-foreground data-[state=active]:border-accent/30 font-medium transition-all duration-150"
              >
                <Wifi className="h-3 w-3" />
                <span className="hidden sm:inline">Serial Monitor</span>
              </TabsTrigger>
            </TabsList>
            {sourceLabels.length > 0 && (
              <span
                aria-label="Serial log sources"
                className="max-w-24 truncate text-[10px] text-muted-foreground sm:max-w-56"
              >
                Sources: {sourceLabels.join(", ")}
              </span>
            )}
          </div>

          {/* Actions & Collapse/Expand Toggle */}
          <div className="flex items-center gap-1.5">
            {activeTab === "serial" && serialLogs && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={copied ? "Serial logs copied" : "Copy serial logs"}
                      className="h-6 px-2 text-[11px]"
                      onClick={handleCopySerialLogs}
                    >
                      <Copy className="h-3 w-3" />
                      <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Copy captured serial logs</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Save serial logs"
                      className="h-6 px-2 text-[11px]"
                      onClick={handleSaveSerialLogs}
                    >
                      <FileDown className="h-3 w-3" />
                      <span className="hidden sm:inline">Save</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Export captured serial logs</TooltipContent>
                </Tooltip>
              </>
            )}
            {serialLogs && (
              <label className="flex items-center gap-1 whitespace-nowrap text-[10px] text-muted-foreground">
                <input
                  type="checkbox"
                  aria-label="Include serial logs in AI analysis"
                  checked={includeSerialLogsInAnalysis}
                  onChange={(event) =>
                    onIncludeSerialLogsInAnalysisChange?.(event.target.checked)
                  }
                />
                <span className="hidden sm:inline">Use logs in Analyze</span>
              </label>
            )}
            {copyError && (
              <span role="alert" className="text-[10px] text-destructive">
                {copyError}
              </span>
            )}
            {!isCollapsed && hasCurrentContent && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`h-6 px-2 text-[11px] gap-1 rounded transition-all duration-150 active:scale-95 ${
                      cleared
                        ? "text-success bg-success/20"
                        : "text-muted-foreground hover:text-destructive hover:bg-accent/60"
                    }`}
                    onClick={handleClearCurrent}
                    aria-label="Clear active log panel"
                  >
                    {cleared ? (
                      <>
                        <Check className="h-3 w-3" />
                        <span className="hidden sm:inline font-medium">Cleared</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-3 w-3" />
                        <span className="hidden sm:inline">Clear</span>
                      </>
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {cleared ? "Cleared!" : `Clear ${activeTab === "compiler" ? "compiler output" : "serial logs"}`}
                </TooltipContent>
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 max-md:h-10 max-md:w-10 text-muted-foreground hover:text-foreground hover:bg-accent/60 rounded transition-all duration-150 active:scale-95"
                  onClick={onToggleCollapse}
                  aria-label={isCollapsed ? "Expand diagnostic drawer" : "Collapse diagnostic drawer"}
                >
                  {isCollapsed ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {isCollapsed ? "Expand diagnostic drawer" : "Collapse diagnostic drawer"}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* Tab Contents (only when expanded) */}
        <div className={`relative flex min-h-0 flex-1 overflow-hidden bg-background ${isCollapsed ? "hidden" : ""}`}>
            <TabsContent value="compiler" className="m-0 h-full min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden">
              <div className="flex h-full min-h-0 flex-col md:flex-row">
                <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
                  <CodeEditor
                    value={compilerOutput}
                    onChange={onCompilerChange}
                    language="bash"
                    placeholder="Run Verify or paste GCC / Clang / arduino-cli compiler diagnostics, build errors, or linker outputs here…"
                  />
                </div>
                {(verifySummary || verifyDiagnostics.length > 0) && (
                  <aside
                    aria-label="Compiler diagnostics"
                    className="max-h-40 shrink-0 overflow-y-auto border-t border-border/60 bg-muted/30 p-3 md:h-full md:max-h-none md:w-80 md:border-l md:border-t-0"
                  >
                    {verifySummary && (
                      <div className="mb-2 text-xs font-medium text-foreground">
                        {verifySummary}
                      </div>
                    )}
                    {verifyRanInBrowser && (
                      <p className="mb-2 text-[11px] text-muted-foreground">
                        Compiled in your browser with GNU avr-gcc (GPL-3.0).{" "}
                        <a
                          href="/licenses#avr-gcc-wasm"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-2 hover:text-foreground"
                        >
                          Licences and source
                        </a>
                      </p>
                    )}
                    {verifyDiagnostics.length > 0 ? (
                      <ul className="space-y-1.5">
                        {verifyDiagnostics.map((diag, idx) => (
                          <li
                            key={`${diag.file}-${diag.line ?? "x"}-${diag.column ?? "y"}-${idx}`}
                            className="rounded border border-border/60 bg-background/80 p-2 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`font-mono text-[10px] uppercase tracking-wider ${
                                  diag.severity === "error"
                                    ? "font-semibold text-destructive"
                                    : diag.severity === "warning"
                                      ? "font-semibold text-foreground"
                                      : "text-muted-foreground"
                                }`}
                              >
                                {diag.severity}
                              </span>
                              <span className="truncate font-mono text-[10px] text-muted-foreground">
                                {diag.file}
                                {diag.line !== null ? `:${diag.line}` : ""}
                                {diag.column !== null ? `:${diag.column}` : ""}
                              </span>
                            </div>
                            <p className="mt-1 break-words text-foreground/90">
                              {diag.message}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        No compiler errors or warnings reported.
                      </p>
                    )}
                  </aside>
                )}
              </div>
            </TabsContent>

            <TabsContent value="serial" className="m-0 h-full min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden">
              <div className="flex h-full min-h-0 flex-col md:flex-row">
                <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
                  <CodeEditor
                    value={serialLogs}
                    onChange={handleSerialEditorChange}
                    language="bash"
                    placeholder="Paste Serial Monitor traces, UART console logs, panic dumps, or FreeRTOS assertion logs here…"
                  />
                </div>
                {backtrace && (
                  <aside className="max-h-36 shrink-0 overflow-y-auto border-t border-border/60 bg-muted/30 p-3 md:h-full md:max-h-none md:w-64 md:border-l md:border-t-0">
                    <h3 className="mb-2 text-xs font-medium text-foreground">
                      ESP32 backtrace
                      <span className="ml-2 font-mono text-muted-foreground">
                        {backtrace.frames.length} frames
                      </span>
                    </h3>
                    <ol className="space-y-1.5">
                      {backtrace.frames.map((frame, index) => (
                        <li
                          key={`${frame.offset}-${frame.module}-${index}`}
                          className="flex min-w-0 items-start gap-2 text-[11px]"
                        >
                          <span className="w-5 shrink-0 text-right font-mono text-muted-foreground">
                            {index + 1}
                          </span>
                          <code className="min-w-0 break-all font-mono text-foreground/80">
                            {frame.offset !== undefined &&
                              `0x${frame.offset.toString(16)}`}
                            {frame.module && ` → ${frame.module}`}
                          </code>
                        </li>
                      ))}
                    </ol>
                  </aside>
                )}
              </div>
            </TabsContent>

            <TabsContent value="monitor" forceMount className="m-0 h-full min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden">
              <SerialMonitor
                value={serialLogs}
                onChange={handleSerialMonitorChange}
                onDataSource={(source) => {
                  if (serialLogSources.includes(source)) return;
                  onSerialLogSourcesChange?.([...serialLogSources, source]);
                }}
                deviceType="esp32"
                crashScenario="none"
                className="h-full"
              />
            </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
