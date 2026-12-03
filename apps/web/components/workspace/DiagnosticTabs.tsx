"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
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
import { SerialMonitor } from "@/components/serial/SerialMonitor";
import { parseBacktrace } from "@/lib/serial-service";

interface DiagnosticTabsProps {
  compilerOutput: string;
  onCompilerChange: (v: string) => void;
  serialLogs: string;
  onSerialChange: (v: string) => void;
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
  serialLogs,
  onSerialChange,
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

  const compilerLines = compilerOutput ? compilerOutput.split("\n").length : 0;
  const serialLines = serialLogs ? serialLogs.split("\n").length : 0;
  const backtrace = useMemo(() => parseBacktrace(serialLogs), [serialLogs]);

  const handleClearCurrent = () => {
    if (activeTab === "compiler") {
      onCompilerChange("");
    } else if (activeTab === "serial") {
      onSerialChange("");
    }
    setCleared(true);
    setTimeout(() => setCleared(false), 1500);
  };

  const handleTabChange = (value: string) => {
    if (value !== "compiler" && value !== "serial" && value !== "monitor") return;
    setUncontrolledActiveTab(value);
    onActiveTabChange?.(value);
  };

  const hasCurrentContent =
    activeTab === "compiler"
      ? Boolean(compilerOutput)
      : activeTab === "serial" && Boolean(serialLogs);

  return (
    <div id="workspace-diagnostics" className={`flex flex-col bg-background border-t border-border/60 overflow-hidden transition-all duration-200 ${className}`}>
      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        className="flex flex-1 flex-col h-full overflow-hidden"
      >
        {/* Diagnostic Bar Header */}
        <div className="flex items-center justify-between px-3 py-1.5 bg-muted/40 border-b border-border/50 shrink-0">
          <div className="flex items-center gap-2">
            <TabsList className="h-7 bg-muted p-0.5 border border-border/60 rounded-md">
              <TabsTrigger
                value="compiler"
                aria-label="Compiler output"
                className="h-6 px-2.5 text-xs gap-1.5 data-[state=active]:bg-[var(--accent-purple)]/15 data-[state=active]:text-foreground data-[state=active]:border-[var(--accent-purple)]/30 font-medium transition-all duration-150"
              >
                <FileTerminal className="h-3 w-3 text-[var(--color-warning-amber)]" />
                <span className="hidden sm:inline">Compiler Output</span>
                {compilerLines > 0 && (
                  <span className="ml-1 rounded bg-accent/60 px-1 text-[9px] font-mono text-muted-foreground">
                    {compilerLines}
                  </span>
                )}
              </TabsTrigger>

              <TabsTrigger
                value="serial"
                aria-label="Serial and UART logs"
                className="h-6 px-2.5 text-xs gap-1.5 data-[state=active]:bg-[var(--accent-purple)]/15 data-[state=active]:text-foreground data-[state=active]:border-[var(--accent-purple)]/30 font-medium transition-all duration-150"
              >
                <Terminal className="h-3 w-3 text-[var(--accent-indigo)]" />
                <span className="hidden sm:inline">Serial / UART Logs</span>
                {serialLines > 0 && (
                  <span className="ml-1 rounded bg-accent/60 px-1 text-[9px] font-mono text-muted-foreground">
                    {serialLines}
                  </span>
                )}
              </TabsTrigger>

              <TabsTrigger
                value="monitor"
                aria-label="Live serial monitor"
                className="h-6 px-2.5 text-xs gap-1.5 data-[state=active]:bg-[var(--accent-purple)]/15 data-[state=active]:text-foreground data-[state=active]:border-[var(--accent-purple)]/30 font-medium transition-all duration-150"
              >
                <Wifi className="h-3 w-3 text-[var(--color-emerald)]" />
                <span className="hidden sm:inline">Live Serial Monitor</span>
              </TabsTrigger>
            </TabsList>
          </div>

          {/* Actions & Collapse/Expand Toggle */}
          <div className="flex items-center gap-1.5">
            {!isCollapsed && hasCurrentContent && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`h-6 px-2 text-[11px] gap-1 rounded transition-all duration-150 active:scale-95 ${
                      cleared
                        ? "text-[var(--color-warning-amber)] bg-[var(--color-warning-amber)]/10"
                        : "text-muted-foreground hover:text-[var(--color-error-red)] hover:bg-accent/60"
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
                  className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-accent/60 rounded transition-all duration-150 active:scale-95"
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
        {!isCollapsed && (
          <div className="flex flex-1 overflow-hidden relative bg-background">
            <TabsContent value="compiler" className="flex-1 h-full m-0 data-[state=inactive]:hidden overflow-hidden">
              <CodeEditor
                value={compilerOutput}
                onChange={onCompilerChange}
                language="bash"
                placeholder="Paste GCC / Clang / ARM-GCC compiler diagnostics, build errors, or linker outputs here…"
              />
            </TabsContent>

            <TabsContent value="serial" className="flex-1 h-full m-0 data-[state=inactive]:hidden overflow-hidden">
              <div className="flex h-full min-h-0 flex-col md:flex-row">
                <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
                  <CodeEditor
                    value={serialLogs}
                    onChange={onSerialChange}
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

            <TabsContent value="monitor" className="flex-1 h-full m-0 data-[state=inactive]:hidden overflow-hidden">
              <SerialMonitor
                onChange={onSerialChange}
                isMockMode={true}
                deviceType="esp32"
                crashScenario="none"
                className="h-full"
              />
            </TabsContent>
          </div>
        )}
      </Tabs>
    </div>
  );
}
