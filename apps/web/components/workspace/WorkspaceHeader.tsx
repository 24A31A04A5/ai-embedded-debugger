"use client";

import React, { useRef } from "react";
import Link from "next/link";
import {
  ChevronDown,
  FolderOpen,
  History,
  Loader2,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Sparkles,
  Upload,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserButton } from "@clerk/nextjs";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { AIActivityVisualizer } from "@/components/ai/AIActivityVisualizer";
import {
  type DebugSessionSummary,
  BOARD_TYPES,
  type BoardType,
} from "@/lib/api-client";

export type Project = {
  id: string;
  name: string;
  description?: string;
  active?: boolean;
};

interface WorkspaceHeaderProps {
  sidebarOpen: boolean;
  mobileSidebarOpen: boolean;
  onToggleSidebar: () => void;
  onToggleMobileSidebar: () => void;
  activeProject?: Project;
  projects?: Project[];
  onSelectProject?: (id: string) => void;
  onCreateProject?: () => void;
  sessions?: DebugSessionSummary[];
  activeSessionId?: string | null;
  onSelectSession?: (id: string) => void;
  isAnalyzing: boolean;
  onAnalyze: () => void;
  canAnalyze: boolean;
  analyzeDisabledReason?: string;
  hasDiagnosis: boolean;
  onOpenVoiceMode: () => void;
  // Board selection
  selectedBoard?: BoardType;
  onBoardChange?: (board: BoardType) => void;
  // File upload
  isUploading?: boolean;
  onUploadFile?: (file: File) => void;
  fileInputRef?: React.RefObject<HTMLInputElement>;
}

export function WorkspaceHeader({
  sidebarOpen,
  mobileSidebarOpen,
  onToggleSidebar,
  onToggleMobileSidebar,
  activeProject,
  projects = [],
  onSelectProject,
  onCreateProject,
  sessions = [],
  activeSessionId,
  onSelectSession,
  isAnalyzing,
  onAnalyze,
  canAnalyze,
  analyzeDisabledReason,
  hasDiagnosis,
  onOpenVoiceMode,
  selectedBoard,
  onBoardChange,
  isUploading = false,
  onUploadFile,
  fileInputRef: externalFileInputRef,
}: WorkspaceHeaderProps) {
  const activeSession = sessions.find((s) => s.id === activeSessionId);

  // Create file input ref internally if not provided, otherwise use the external one
  const internalFileInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = externalFileInputRef || internalFileInputRef;

  return (
    <header className="relative z-20 flex min-h-[52px] w-full min-w-0 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background/90 px-2.5 backdrop-blur-xl sm:px-4">
      {/* Left Context: Brand & Sidebar Toggles */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {/* Desktop sidebar toggle */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="hidden h-7 w-7 rounded-md text-muted-foreground hover:bg-accent/60 hover:text-foreground lg:inline-flex"
              onClick={onToggleSidebar}
              aria-label={sidebarOpen ? "Close sidebar" : "Open sidebar"}
            >
              {sidebarOpen ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          </TooltipContent>
        </Tooltip>

        {/* Mobile sidebar toggle */}
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 rounded-md text-muted-foreground hover:bg-accent/60 hover:text-foreground lg:hidden"
          onClick={onToggleMobileSidebar}
          aria-label={mobileSidebarOpen ? "Close navigation" : "Open navigation"}
        >
          {mobileSidebarOpen ? (
            <PanelLeftClose className="h-4 w-4" />
          ) : (
            <PanelLeftOpen className="h-4 w-4" />
          )}
        </Button>

        <Separator orientation="vertical" className="h-4 hidden sm:block bg-border/40" />

        {/* Brand Mark */}
        <Link
          href="/"
          className="flex min-w-0 shrink-0 items-center gap-2 group"
          aria-label="EmbedIQ home"
        >
          <BrandLogo
            priority
            sizes="(max-width: 640px) 32px, 36px"
            className="h-7 w-7 shrink-0 object-contain transition-transform group-hover:scale-[1.03] sm:h-8 sm:w-8"
          />
          <span className="hidden max-w-[180px] truncate text-sm font-semibold tracking-tight text-foreground xl:inline">
            EmbedIQ
          </span>
        </Link>
      </div>

      {/* Center Context: Project & Session Selectors */}
      <div className="mx-1 flex min-w-0 flex-1 items-center justify-center gap-1.5 sm:mx-2 sm:gap-2">
        {/* Project Selector */}
        {projects.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 max-w-[44px] gap-1.5 overflow-hidden rounded-lg border border-border/60 px-2 text-xs font-medium text-foreground hover:bg-accent/60 sm:max-w-[180px] sm:px-2.5 md:max-w-xs"
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden truncate sm:inline">{activeProject ? activeProject.name : "Select Project"}</span>
                <ChevronDown className="hidden h-3 w-3 shrink-0 text-muted-foreground sm:inline" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-56 bg-popover/95 backdrop-blur-xl border-border/80">
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
                Active Project
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {projects.map((p) => (
                <DropdownMenuItem
                  key={p.id}
                  onClick={() => onSelectProject?.(p.id)}
                  className={`flex items-center justify-between text-xs cursor-pointer ${
                    p.id === activeProject?.id
                      ? "bg-accent font-medium text-foreground"
                      : "text-foreground/80 hover:text-foreground"
                  }`}
                >
                  <span className="truncate">{p.name}</span>
                  {p.id === activeProject?.id && (
                    <div className="h-1.5 w-1.5 rounded-full bg-[var(--accent-purple)] shadow-[0_0_6px_var(--accent-purple)] shrink-0" />
                  )}
                </DropdownMenuItem>
              ))}
              {onCreateProject && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={onCreateProject}
                    className="flex cursor-pointer items-center gap-2 text-xs text-foreground hover:bg-accent"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create new project</span>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : onCreateProject ? (
          <Button
            variant="outline"
            size="sm"
            onClick={onCreateProject}
            aria-label="Create project"
            className="h-8 gap-1.5 px-2 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New Project</span>
          </Button>
        ) : null}

        {/* Active Session Dropdown (Desktop >= md) */}
        {sessions.length > 0 && (
          <div className="hidden items-center lg:flex">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 px-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent/60 border border-border/50 rounded-lg max-w-[170px]"
                >
                  <History className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {activeSession ? activeSession.title : "Active Session"}
                  </span>
                  <ChevronDown className="h-3 w-3 text-muted-foreground/60 shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64 bg-popover/95 backdrop-blur-xl border-border/80">
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
                  Debug Sessions ({sessions.length})
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {sessions.slice(0, 8).map((s) => (
                  <DropdownMenuItem
                    key={s.id}
                    onClick={() => onSelectSession?.(s.id)}
                    className={`flex flex-col items-start gap-0.5 text-xs cursor-pointer py-1.5 ${
                      s.id === activeSessionId
                        ? "bg-accent font-medium text-foreground"
                        : "text-foreground/80"
                    }`}
                  >
                    <span className="truncate w-full font-medium">{s.title}</span>
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {new Date(s.created_at).toLocaleDateString()}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}

        {/* Status indicator with AI Activity Visualizer */}
        <div className="hidden lg:flex items-center gap-2">
          <AIActivityVisualizer
            state={isAnalyzing ? "analyzing" : hasDiagnosis ? "completed" : "idle"}
            size={24}
            showBadge={false}
          />
          <Badge
            variant={
              isAnalyzing
                ? "ai"
                : hasDiagnosis
                  ? "success"
                  : "outline"
            }
            className="text-[10px] font-mono"
          >
            {isAnalyzing ? "Analyzing" : hasDiagnosis ? "Ready" : "Idle"}
          </Badge>
        </div>
      </div>

      {/* File Upload Button */}
      {onUploadFile && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-md text-muted-foreground hover:text-[var(--accent-purple)] hover:bg-[var(--accent-purple)]/10 transition-all duration-150 active:scale-95"
              aria-label="Upload source file"
              disabled={isUploading}
              onClick={() => {
                const current = fileInputRef.current;
                if (current) current.click();
              }}
            >
              {isUploading ? (
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-purple)]" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {isUploading ? "Uploading..." : "Upload source file"}
          </TooltipContent>
        </Tooltip>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept=".c,.cpp,.h,.hpp,.cc,.cxx,.ino,.py,.log"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && onUploadFile) onUploadFile(f);
          e.target.value = "";
        }}
      />

      {/* Board Selector */}
      {onBoardChange && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent/60 border border-border/50 rounded-lg"
              aria-label="Select target board"
            >
              <span className="text-lg">{selectedBoard ? BOARD_TYPES.find(b => b.value === selectedBoard)?.icon : "🛰️"}</span>
              <span className="hidden sm:inline">
                {selectedBoard
                  ? BOARD_TYPES.find(b => b.value === selectedBoard)?.label
                  : "Select Board"}
              </span>
              <ChevronDown className="h-3 w-3 text-muted-foreground/60 shrink-0" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 bg-popover/95 backdrop-blur-xl border-border/80">
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
              Target Board
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {BOARD_TYPES.map((board) => (
              <DropdownMenuItem
                key={board.value}
                onClick={() => onBoardChange(board.value)}
                className="flex items-center justify-between text-xs cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <span className="text-lg">{board.icon}</span>
                  <span className={board.value === selectedBoard ? "font-medium text-foreground" : "text-foreground/80"}>
                    {board.label}
                  </span>
                </div>
                {board.value === selectedBoard && (
                  <div className="h-1.5 w-1.5 rounded-full bg-[var(--accent-purple)] shadow-[0_0_6px_var(--accent-purple)] shrink-0" />
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {/* Right Actions: Primary Analyze Button & User Profile */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 w-8 shrink-0 px-0 sm:w-auto sm:gap-1.5 sm:px-2"
          onClick={onOpenVoiceMode}
          aria-label="Open Voice Mode"
        >
          <Mic className="h-4 w-4" />
          <span className="hidden sm:inline">Voice Mode</span>
        </Button>
        <ThemeToggle />
        <Button
          size="sm"
          variant="default"
          className="h-8 w-8 shrink-0 gap-1.5 px-0 text-xs font-semibold sm:w-auto sm:px-3"
          onClick={onAnalyze}
          disabled={isAnalyzing || !canAnalyze}
          title={analyzeDisabledReason}
          aria-label={isAnalyzing ? "Analyzing" : "Analyze with AI"}
        >
          {isAnalyzing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">{isAnalyzing ? "Analyzing..." : "Analyze"}</span>
        </Button>

        <Separator orientation="vertical" className="hidden h-4 bg-border/60 sm:block" />

        <div className="flex items-center">
          <UserButton
            appearance={{
              elements: {
                avatarBox: "h-7 w-7 rounded-lg ring-1 ring-border/60 transition-all hover:ring-foreground/40",
              },
            }}
          />
        </div>
      </div>
    </header>
  );
}
