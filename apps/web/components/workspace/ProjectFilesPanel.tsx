"use client";

import React, { useRef, useState } from "react";
import {
  Clock,
  Circle,
  Download,
  FileCode,
  FileText,
  FolderOpen,
  History,
  Loader2,
  Search,
  Trash2,
  Upload,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Empty,
  EmptyDescription,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  type ProjectFileMetadata,
  type DebugSessionSummary,
} from "@/lib/api-client";
import { PROJECT_FILE_ACCEPT } from "@/lib/project-files";

function fileIcon(fileType: string, filename: string) {
  if (fileType === "log") {
    return <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
  }
  const ext = filename.split(".").pop()?.toLowerCase();
  if (ext === "ino") {
    return <FileCode className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
  }
  return <FileCode className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface ProjectFilesPanelProps {
  files: ProjectFileMetadata[];
  selectedFileId: string | null;
  isUploading: boolean;
  onUpload: (file: File) => void;
  onSelectFile: (fileId: string) => void;
  onDeleteFile: (fileId: string) => void;
  onDownloadFile?: (fileId: string) => void;
  sessions: DebugSessionSummary[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  activeFileName?: string;
  compilerOutput?: string;
  serialLogs?: string;
  className?: string;
  onCollapse?: () => void;
}

export function ProjectFilesPanel({
  files,
  selectedFileId,
  isUploading,
  onUpload,
  onSelectFile,
  onDeleteFile,
  onDownloadFile,
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
  activeFileName,
  compilerOutput,
  serialLogs,
  className = "",
  onCollapse,
}: ProjectFilesPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [fileSearch, setFileSearch] = useState("");

  const filteredFiles = files.filter((file) =>
    file.filename.toLowerCase().includes(fileSearch.trim().toLowerCase())
  );

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onUpload(file);
  };

  const openEditors = [
    activeFileName ? { label: activeFileName } : null,
    compilerOutput?.trim() ? { label: "Compiler Output" } : null,
    serialLogs?.trim() ? { label: "Serial / UART" } : null,
  ].filter(Boolean) as Array<{ label: string }>;

  return (
    <div className={`flex h-full flex-col overflow-hidden bg-background ${className}`}>
      <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3 py-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground font-mono">
            Explorer
          </span>
        </div>
        {onCollapse ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-[10px]"
            onClick={onCollapse}
          >
            Hide
          </Button>
        ) : (
          <span className="hidden text-[10px] font-mono text-muted-foreground/50 lg:inline">IDE</span>
        )}
      </div>

      {/* Open Editors */}
      <div className="border-b border-border/40 px-3 py-2">
        <div className="mb-2 flex items-center gap-1.5 min-w-0">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground font-mono">
            Open Editors
          </span>
        </div>
        <div className="space-y-1">
          {openEditors.length === 0 ? (
            <div className="rounded-md border border-dashed border-border/40 bg-muted/20 px-2.5 py-2 text-[11px] text-muted-foreground/60">
              No files open.
            </div>
          ) : (
            openEditors.map((editor) => (
                <Marker
                  key={editor.label}
                  variant="border"
                  className="gap-2 rounded-md border-border/70 bg-muted/40 px-2.5 py-1.5 text-foreground"
                >
                  <MarkerIcon>
                    <Circle className="size-2 fill-current text-muted-foreground" />
                  </MarkerIcon>
                  <MarkerContent className="truncate font-mono text-xs">
                    {editor.label}
                  </MarkerContent>
                </Marker>
            ))
          )}
        </div>
      </div>

      {/* 1. Project Files Section */}
      <div
        className={`flex flex-1 flex-col min-h-0 border-b border-border/40 transition-all duration-150 ${
          isDraggingOver ? "ring-1 ring-inset ring-border/50 bg-border/5" : ""
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 bg-card/40 border-b border-border/30">
          <div className="flex items-center gap-1.5 min-w-0">
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground font-mono">
              Source &amp; Logs
            </span>
            {files.length > 0 && (
              <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5 font-mono text-muted-foreground border-border/50">
                {files.length}
              </Badge>
            )}
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-accent/10 rounded transition-all duration-150 active:scale-95"
                aria-label="Upload source file"
                disabled={isUploading}
                onClick={() => inputRef.current?.click()}
              >
                {isUploading ? (
                  <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
                ) : (
                  <Upload className="h-3 w-3" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left">
              {isUploading ? "Uploading..." : "Upload source file or log"}
            </TooltipContent>
          </Tooltip>
          <input
            ref={inputRef}
            type="file"
            accept={PROJECT_FILE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUpload(f);
              e.target.value = "";
            }}
          />
        </div>

        {/* Drag-over indicator */}
        {isDraggingOver && (
          <div className="mx-2 mt-2 flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-border/40 bg-border/20 py-2 text-[11px] text-muted-foreground font-medium pointer-events-none">
            <Upload className="h-3 w-3" />
            <span>Drop to upload</span>
          </div>
        )}

        {/* File list */}
        <nav className="flex-1 overflow-y-auto p-1.5 space-y-0.5" aria-label="File list">
          {files.length > 0 && (
            <InputGroup className="px-1 pb-1">
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <Input
                type="search"
                value={fileSearch}
                onChange={(event) => setFileSearch(event.target.value)}
                placeholder="Filter files"
                aria-label="Filter project files"
                className="h-8 bg-background/70 pl-8 text-xs"
              />
            </InputGroup>
          )}

          {files.length === 0 && !isUploading && (
            <button
              type="button"
              className="group mt-2 flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/50 bg-card/20 px-3 py-5 text-center transition-all duration-150 hover:border-foreground/20 hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20"
              onClick={() => inputRef.current?.click()}
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted/40 border border-border/40 group-hover:border-foreground/20 text-muted-foreground group-hover:text-foreground transition-all duration-150">
                <Upload className="h-4 w-4" />
              </div>
              <span className="text-[11px] text-muted-foreground leading-snug">
                Upload firmware or logs<br />
                <span className="text-[9px] text-muted-foreground/60 font-mono">
                  .c, .h, .cpp, .ino, .py, .log
                </span>
              </span>
            </button>
          )}

          {isUploading && (
            <div className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-muted-foreground bg-card/40 border border-border/20 animate-pulse">
              <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
              <span>Uploading file...</span>
            </div>
          )}

          {files.length > 0 && filteredFiles.length === 0 && (
            <p className="px-2 py-4 text-center text-xs text-muted-foreground">
              No files match this filter.
            </p>
          )}

          {filteredFiles.map((f) => {
            const isSelected = selectedFileId === f.id;
            return (
              <ContextMenu key={f.id}>
                <ContextMenuTrigger asChild>
                  <div
                    className={`group flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-all duration-150 cursor-pointer border ${
                      isSelected
                        ? "bg-accent border-border text-foreground font-medium shadow-sm"
                        : "border-transparent text-muted-foreground hover:bg-card/50 hover:text-foreground hover:border-border/30"
                    }`}
                    onClick={() => onSelectFile(f.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") onSelectFile(f.id);
                    }}
                    aria-pressed={isSelected}
                  >
                    {fileIcon(f.file_type, f.filename)}
                    <div className="flex min-w-0 flex-1 flex-col">
                      <HoverCard openDelay={250}>
                        <HoverCardTrigger asChild>
                          <span
                            className="truncate text-xs font-medium text-foreground/90 font-mono"
                            title={f.filename}
                          >
                            {f.filename}
                          </span>
                        </HoverCardTrigger>
                        <HoverCardContent align="start" className="w-56 space-y-1.5">
                          <p className="break-all font-mono text-xs font-medium">{f.filename}</p>
                          <p className="text-xs text-muted-foreground">
                            {f.file_type === "log" ? "Diagnostic log" : "Source file"}
                          </p>
                          <p className="text-xs text-muted-foreground">{formatSize(f.size_bytes)}</p>
                        </HoverCardContent>
                      </HoverCard>
                      <span className="text-[10px] text-muted-foreground/60 font-mono">
                        {formatSize(f.size_bytes)}
                      </span>
                    </div>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground/40 hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 pointer-coarse:h-9 pointer-coarse:w-9 pointer-coarse:opacity-100 transition-all duration-150 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-destructive/50"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteFile(f.id);
                          }}
                          aria-label={`Delete ${f.filename}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right">Delete {f.filename}</TooltipContent>
                    </Tooltip>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem onSelect={() => onSelectFile(f.id)}>
                    <FileCode />
                    Open {f.filename}
                  </ContextMenuItem>
                  {onDownloadFile && (
                    <ContextMenuItem onSelect={() => onDownloadFile(f.id)}>
                      <Download />
                      Download
                    </ContextMenuItem>
                  )}
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant="destructive"
                    onSelect={() => onDeleteFile(f.id)}
                  >
                    <Trash2 />
                    Delete file
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </nav>
      </div>

      {/* 2. Debug Sessions History Section */}
      <div className="flex flex-1 flex-col min-h-0">
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 bg-card/40 border-b border-border/30">
          <div className="flex items-center gap-1.5 min-w-0">
            <History className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground font-mono">
              Diagnostic History
            </span>
            {sessions.length > 0 && (
              <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5 font-mono text-muted-foreground border-border/50">
                {sessions.length}
              </Badge>
            )}
          </div>
        </div>

        {/* Sessions list */}
        <nav className="flex-1 overflow-y-auto p-1.5 space-y-0.5" aria-label="Session list">
          {sessions.length === 0 ? (
            <Empty className="min-h-32 gap-2 border-0 p-4 text-muted-foreground">
              <EmptyMedia variant="icon">
                <History className="size-4" />
              </EmptyMedia>
              <EmptyTitle className="text-xs font-medium">No sessions yet</EmptyTitle>
              <EmptyDescription className="text-[11px]">
                Analyze a project to create its first diagnostic session.
              </EmptyDescription>
            </Empty>
          ) : (
            sessions.map((s) => {
              const isActive = activeSessionId === s.id;
              return (
                <div
                  key={s.id}
                  className={`group flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-all duration-150 cursor-pointer border ${
                    isActive
                      ? "bg-accent/15 border-accent/30 text-foreground font-medium shadow-sm"
                      : "border-transparent text-muted-foreground hover:bg-card/50 hover:text-foreground hover:border-border/30"
                  }`}
                  onClick={() => onSelectSession(s.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onSelectSession(s.id); }}
                  aria-pressed={isActive}
                >
                  <Clock className={`h-3 w-3 shrink-0 ${isActive ? "text-accent" : "text-muted-foreground/60"}`} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-xs font-medium text-foreground/90" title={s.title}>
                      {s.title}
                    </span>
                    <span className="text-[9px] text-muted-foreground/60 font-mono">
                      {new Date(s.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground/40 hover:text-[var(--color-error-red)] hover:bg-[var(--color-error-red)]/10 opacity-0 group-hover:opacity-100 pointer-coarse:h-9 pointer-coarse:w-9 pointer-coarse:opacity-100 transition-all duration-150 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-error-red)]/50"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSession(s.id);
                        }}
                        aria-label={`Delete session ${s.title}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right">Delete session</TooltipContent>
                  </Tooltip>
                </div>
              );
            })
          )}
        </nav>
      </div>
    </div>
  );
}
