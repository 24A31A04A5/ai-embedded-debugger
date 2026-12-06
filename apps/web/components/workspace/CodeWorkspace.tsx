"use client";

import React, { useState } from "react";
import {
  Check,
  Copy,
  Eye,
  FileDown,
  FileCode,
  FolderOpen,
  Loader2,
  MoreHorizontal,
  PanelBottom,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  Wrench,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarTrigger,
} from "@/components/ui/menubar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CodeEditor } from "@/components/CodeEditor";

interface CodeWorkspaceProps {
  value: string;
  onChange: (v: string) => void;
  activeFileName?: string;
  onClear?: () => void;
  className?: string;
  // Undo/Redo support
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
}

export function CodeWorkspace({
  value,
  onChange,
  activeFileName = "main.c",
  onClear,
  className = "",
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onAnalyze,
  isAnalyzing = false,
  canAnalyze = false,
  analyzeDisabledReason,
  onOpenFiles,
  language = "c",
  onPreviewFix,
  canPreviewFix = false,
  onApplyFix,
  canApplyFix = false,
  onRevert,
  canRevert = false,
  onExportPatch,
  canExportPatch = false,
  onToggleDiagnostics,
}: CodeWorkspaceProps) {
  const [copied, setCopied] = useState(false);
  const [cleared, setCleared] = useState(false);

  const handleCopy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error("Failed to copy code", e);
    }
  };

  const handleClear = () => {
    if (!onClear) return;
    onClear();
    setCleared(true);
    setTimeout(() => setCleared(false), 1500);
  };

  // Compute real metrics from actual code
  const lineCount = value ? value.split("\n").length : 0;
  const charCount = value ? value.length : 0;
  const isCpp = language === "cpp";
  return (
    <div id="workspace-code-editor" className={`relative flex min-w-0 flex-1 flex-col overflow-hidden border border-border/60 bg-background ${className}`}>
      {/* Editor Tab Framing Bar */}
      <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3 py-1.5 shrink-0 select-none">
        {/* Active file tab */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted border border-border text-foreground font-mono text-xs transition-all duration-150">
            <FileCode className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="font-medium truncate max-w-[140px] sm:max-w-[220px]">
              {activeFileName}
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground ml-1 shrink-0" />
          </div>

          <Badge variant="outline" className="hidden sm:inline-flex text-[10px] font-mono text-muted-foreground border-border/40 py-0.5 rounded-md">
            {isCpp ? "C++20" : "C11 (GCC)"}
          </Badge>
        </div>

        {/* Real Code Stats & Quick Actions */}
        <div className="flex items-center gap-2">
          {lineCount > 0 && (
            <div className="hidden sm:flex items-center gap-2 text-[10px] font-mono text-muted-foreground/70 pr-1">
              <span>{lineCount} lines</span>
              <span>•</span>
              <span>{charCount} chars</span>
            </div>
          )}

          {value && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className={`h-6 px-2 text-[11px] gap-1 rounded-md transition-all duration-150 active:scale-95 ${
                    copied
                      ? "text-[var(--color-emerald)] bg-[var(--color-emerald)]/10"
                      : "text-muted-foreground hover:text-foreground hover:bg-white/5"
                  }`}
                  onClick={handleCopy}
                  aria-label="Copy source code"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3" />
                      <span className="font-medium">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span className="hidden sm:inline">Copy</span>
                    </>
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {copied ? "Copied to clipboard!" : "Copy source code"}
              </TooltipContent>
            </Tooltip>
          )}

          {value && onClear && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className={`h-6 px-2 text-[11px] gap-1 rounded-md transition-all duration-150 active:scale-95 ${
                    cleared
                      ? "text-[var(--color-warning-amber)] bg-[var(--color-warning-amber)]/10"
                      : "text-muted-foreground hover:text-[var(--color-error-red)] hover:bg-white/5"
                  }`}
                  onClick={handleClear}
                  aria-label="Clear code editor"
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
                {cleared ? "Editor cleared" : "Clear editor contents"}
              </TooltipContent>
            </Tooltip>
          )}

        </div>
      </div>

      <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-border/50 bg-muted/40 px-2 py-1">
        <Menubar className="h-8 shrink-0 border-0 bg-transparent p-0 shadow-none">
          <MenubarMenu>
            <MenubarTrigger className="text-xs">File</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onSelect={() => onOpenFiles?.()}>
                <FolderOpen />
                Open file explorer
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem disabled={!canRevert} onSelect={() => onRevert?.()}>
                <RotateCcw />
                Revert to original
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem disabled={!canExportPatch} onSelect={() => onExportPatch?.()}>
                <FileDown />
                Export patch
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger className="text-xs">Edit</MenubarTrigger>
            <MenubarContent>
              <MenubarItem disabled={!canUndo} onSelect={() => onUndo?.()}>
                <Undo2 />
                Undo
              </MenubarItem>
              <MenubarItem disabled={!canRedo} onSelect={() => onRedo?.()}>
                <Redo2 />
                Redo
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger className="text-xs">View</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onSelect={() => onToggleDiagnostics?.()}>
                <PanelBottom />
                Toggle diagnostics
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger className="text-xs">Tools</MenubarTrigger>
            <MenubarContent>
              <MenubarItem disabled={!canAnalyze || isAnalyzing} onSelect={() => onAnalyze?.()}>
                <Sparkles />
                Analyze with AI
              </MenubarItem>
              <MenubarItem disabled={!canPreviewFix} onSelect={() => onPreviewFix?.()}>
                <Eye />
                Preview fix
              </MenubarItem>
              <MenubarItem disabled={!canApplyFix} onSelect={() => onApplyFix?.()}>
                <Wrench />
                Apply fix
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>

        <div className="flex shrink-0 items-center gap-2">
          <ButtonGroup>
            <Button
              size="sm"
              variant="default"
              className="h-7 px-2.5 text-[11px]"
              onClick={onAnalyze}
              disabled={!canAnalyze || isAnalyzing}
              title={analyzeDisabledReason}
            >
              {isAnalyzing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3" />
              )}
              <span>{isAnalyzing ? "Analyzing" : "Analyze"}</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-[11px]"
              onClick={onPreviewFix}
              disabled={!canPreviewFix}
            >
              <Eye className="h-3 w-3" />
              <span>Preview Fix</span>
            </Button>
          </ButtonGroup>

          <ButtonGroup>
            <Button
              size="icon"
              variant="outline"
              className="h-7 w-8"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="outline"
              className="h-7 w-8"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
          </ButtonGroup>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1.5 px-2 text-[11px]"
                aria-label="More editor options"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
                <span>More Options</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem disabled={!canApplyFix} onSelect={() => onApplyFix?.()}>
                <Wrench />
                Apply Fix
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!canRevert} onSelect={() => onRevert?.()}>
                <RotateCcw />
                Revert
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!canExportPatch} onSelect={() => onExportPatch?.()}>
                <FileDown />
                Export Patch
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Editor Content Area */}
      <div className="flex flex-1 overflow-hidden relative bg-background">
        <CodeEditor
          value={value}
          onChange={onChange}
          language={language}
          placeholder="Paste C/C++ firmware source code here, or select an uploaded file from the left panel…"
        />
      </div>
    </div>
  );
}
