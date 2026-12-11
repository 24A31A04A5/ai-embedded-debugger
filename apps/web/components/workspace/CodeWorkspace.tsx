"use client";

import React from "react";
import { FileCode } from "lucide-react";

import { CodeEditor } from "@/components/CodeEditor";

export interface EditorFileTab {
  id: string;
  filename: string;
}

interface CodeWorkspaceProps {
  value: string;
  onChange: (v: string) => void;
  activeFileName?: string;
  onClear?: () => void;
  className?: string;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onAnalyze?: () => void;
  isAnalyzing?: boolean;
  canAnalyze?: boolean;
  analyzeDisabledReason?: string;
  onOpenFiles?: () => void;
  language?: string;
  onPreviewFix?: () => void;
  canPreviewFix?: boolean;
  onApplyFix?: () => void;
  canApplyFix?: boolean;
  onRevert?: () => void;
  canRevert?: boolean;
  onExportPatch?: () => void;
  canExportPatch?: boolean;
  onToggleDiagnostics?: () => void;
  openFiles?: EditorFileTab[];
  selectedFileId?: string | null;
  onSelectOpenFile?: (id: string) => void;
  isDirty?: boolean;
}

export function CodeWorkspace({
  value,
  onChange,
  activeFileName = "untitled",
  className = "",
  language = "c",
  openFiles = [],
  selectedFileId,
  onSelectOpenFile,
  isDirty = false,
}: CodeWorkspaceProps) {
  const lineCount = value ? value.split("\n").length : 0;
  const rawTabs = openFiles.length
    ? openFiles
    : activeFileName
      ? [{ id: selectedFileId ?? "active", filename: activeFileName }]
      : [];
  const tabs = React.useMemo(() => {
    const byFilename = new Map<string, EditorFileTab>();
    for (const tab of rawTabs) {
      const existing = byFilename.get(tab.filename);
      if (!existing || tab.id === selectedFileId) {
        byFilename.set(tab.filename, tab);
      }
    }
    return Array.from(byFilename.values());
  }, [rawTabs, selectedFileId]);

  return (
    <div
      id="workspace-code-editor"
      className={`relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background ${className}`}
    >
      <div className="flex h-9 shrink-0 items-end gap-0 overflow-x-auto border-b border-border bg-muted/50 px-1">
        {tabs.length === 0 ? (
          <div className="mb-px flex h-8 items-center px-3 text-xs text-muted-foreground">No file open</div>
        ) : (
          tabs.map((file) => {
            const active = openFiles.length
              ? file.id === selectedFileId
              : file.filename === activeFileName;
            return (
              <button
                key={file.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectOpenFile?.(file.id)}
                className={`mb-px flex h-8 max-w-[220px] items-center gap-1.5 border border-b-0 px-3 text-xs transition-colors ${
                  active
                    ? "rounded-t-md border-border bg-background font-medium text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <FileCode className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{file.filename}</span>
                {active && isDirty && (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-foreground" aria-label="Unsaved changes" />
                )}
              </button>
            );
          })
        )}
        {lineCount > 0 && (
          <span className="mb-2 ml-auto hidden shrink-0 pr-2 font-mono text-[10px] text-muted-foreground sm:inline">
            {lineCount} lines
          </span>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 overflow-hidden bg-background">
        <CodeEditor
          value={value}
          onChange={onChange}
          language={language}
          placeholder="Open a source file from the explorer, or upload one from File."
        />
      </div>
    </div>
  );
}
