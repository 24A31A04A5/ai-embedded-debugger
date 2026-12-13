"use client";

import React, { useRef } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  Cpu,
  Download,
  FolderOpen,
  History,
  Loader2,
  PanelLeft,
  Plus,
  Save,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand/BrandLogo";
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
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarTrigger,
} from "@/components/ui/menubar";
import { UserButton } from "@clerk/nextjs";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import {
  type DebugSessionSummary,
  BOARD_TYPES,
  type BoardType,
} from "@/lib/api-client";
import type { SerialConnectionState } from "@/lib/serial-service";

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
  onDeleteProject?: (project: Project) => void;
  sessions?: DebugSessionSummary[];
  activeSessionId?: string | null;
  onSelectSession?: (id: string) => void;
  isAnalyzing: boolean;
  onAnalyze: () => void;
  canAnalyze: boolean;
  analyzeDisabledReason?: string;
  hasDiagnosis: boolean;
  onOpenVoiceMode: () => void;
  selectedBoard?: BoardType;
  onBoardChange?: (board: BoardType) => void;
  isUploading?: boolean;
  onUploadFile?: (file: File) => void;
  fileInputRef?: React.RefObject<HTMLInputElement>;
  serialConnection?: SerialConnectionState;
  onOpenSerialMonitor?: () => void;
  onSave?: () => void;
  canSave?: boolean;
  isSaving?: boolean;
  onSaveAs?: () => void;
  canSaveAs?: boolean;
  onDownload?: () => void;
  canDownload?: boolean;
  onVerify?: () => void;
  /** Called when the disabled Verify button is tapped, so touch users still see the reason. */
  onVerifyUnavailable?: () => void;
  canVerify?: boolean;
  isVerifying?: boolean;
  verifyDisabledReason?: string;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canRevert?: boolean;
  onRevert?: () => void;
  canExportPatch?: boolean;
  onExportPatch?: () => void;
  canPreviewFix?: boolean;
  onPreviewFix?: () => void;
  canApplyFix?: boolean;
  onApplyFix?: () => void;
  onToggleDiagnostics?: () => void;
  aiPanelOpen?: boolean;
  onToggleAiPanel?: () => void;
}

const gloss =
  "h-8 shrink-0 max-md:h-10 max-md:min-w-10 rounded-lg border border-border bg-[linear-gradient(180deg,var(--ide-gloss-top),var(--ide-gloss-bottom))] px-2.5 text-xs font-medium text-foreground shadow-[inset_0_1px_0_var(--ide-gloss-highlight),0_1px_2px_oklch(0_0_0/0.06)] transition-all duration-150 hover:-translate-y-px hover:shadow-[inset_0_1px_0_var(--ide-gloss-highlight),0_4px_10px_oklch(0_0_0/0.08)] active:translate-y-0 active:scale-[0.98]";

const solid =
  "h-8 shrink-0 max-md:h-10 max-md:min-w-10 rounded-lg border border-foreground/20 bg-[linear-gradient(180deg,var(--ide-solid-top),var(--ide-solid-bottom))] px-2.5 text-xs font-semibold text-[var(--ide-solid-fg)] shadow-[inset_0_1px_0_oklch(1_0_0/0.16),0_1px_2px_oklch(0_0_0/0.18)] transition-all duration-150 hover:-translate-y-px hover:brightness-110 active:translate-y-0 active:scale-[0.98]";

function portLabel(serialConnection?: SerialConnectionState) {
  const info = serialConnection?.info;
  if (!info?.isOpen || info.state === "disconnected") return "No port";
  if (info.state === "connecting") return "Connecting";
  return info.product || info.manufacturer || info.path || "Web Serial";
}

export function WorkspaceHeader({
  mobileSidebarOpen,
  onToggleSidebar,
  onToggleMobileSidebar,
  activeProject,
  projects = [],
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  sessions = [],
  activeSessionId,
  onSelectSession,
  isAnalyzing,
  onAnalyze,
  canAnalyze,
  analyzeDisabledReason,
  onOpenVoiceMode,
  selectedBoard,
  onBoardChange,
  isUploading = false,
  onUploadFile,
  fileInputRef: externalFileInputRef,
  serialConnection,
  onOpenSerialMonitor,
  onSave,
  canSave = false,
  isSaving = false,
  onSaveAs,
  canSaveAs = false,
  onDownload,
  canDownload = false,
  onVerify,
  onVerifyUnavailable,
  canVerify = false,
  isVerifying = false,
  verifyDisabledReason,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  canRevert = false,
  onRevert,
  canExportPatch = false,
  onExportPatch,
  canPreviewFix = false,
  onPreviewFix,
  canApplyFix = false,
  onApplyFix,
  onToggleDiagnostics,
  aiPanelOpen = false,
  onToggleAiPanel,
}: WorkspaceHeaderProps) {
  const internalFileInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = externalFileInputRef || internalFileInputRef;
  const activeSession = sessions.find((session) => session.id === activeSessionId);
  const boardLabel = selectedBoard
    ? BOARD_TYPES.find((board) => board.value === selectedBoard)?.label
    : "Board";
  const port = portLabel(serialConnection);

  const openFilePicker = () => fileInputRef.current?.click();

  return (
    <header className="relative z-20 shrink-0 border-b border-border bg-background">
      <div className="flex h-10 min-w-0 items-center gap-1.5 px-2 max-md:h-12">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 max-md:h-10 max-md:w-10 lg:hidden"
          onClick={onToggleMobileSidebar}
          aria-label={mobileSidebarOpen ? "Close file explorer" : "Open file explorer"}
        >
          <PanelLeft className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="hidden h-7 w-7 lg:inline-flex"
          onClick={onToggleSidebar}
          aria-label="Toggle file explorer"
        >
          <PanelLeft className="h-4 w-4" />
        </Button>

        <Link href="/" className="flex shrink-0 items-center gap-2 pr-1" aria-label="EmbedIQ home">
          <BrandLogo priority sizes="28px" className="h-6 w-6 object-contain" />
          <span className="hidden text-sm font-semibold tracking-tight sm:inline">EmbedIQ</span>
          <span className="hidden text-xs text-muted-foreground xl:inline">Embedded IDE</span>
        </Link>

        <Menubar className="h-8 min-w-0 flex-1 overflow-x-auto border-0 bg-transparent p-0 shadow-none [scrollbar-width:none] sm:flex-none [&::-webkit-scrollbar]:hidden">
          <MenubarMenu>
            <MenubarTrigger className="h-7 shrink-0 px-2 text-xs max-md:h-10 max-md:px-3">File</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onSelect={() => onCreateProject?.()}>
                <Plus />
                New project
              </MenubarItem>
              <MenubarItem onSelect={onToggleSidebar}>Open file explorer</MenubarItem>
              <MenubarItem disabled={!onUploadFile || isUploading} onSelect={openFilePicker}>
                <Upload />
                Upload source file
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem disabled={!canSave || isSaving} onSelect={() => onSave?.()}>
                <Save />
                <span className="flex-1">{isSaving ? "Saving..." : "Save to project"}</span>
                <span className="ml-4 font-mono text-[10px] text-muted-foreground">Ctrl+S</span>
              </MenubarItem>
              <MenubarItem disabled={!canSaveAs || isSaving} onSelect={() => onSaveAs?.()}>
                <Save />
                <span className="flex-1">Save As...</span>
                <span className="ml-4 font-mono text-[10px] text-muted-foreground">Ctrl+Shift+S</span>
              </MenubarItem>
              <MenubarItem disabled={!canDownload} onSelect={() => onDownload?.()}>
                <Download />
                Download to computer
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem disabled={!canRevert} onSelect={() => onRevert?.()}>
                Revert to original
              </MenubarItem>
              <MenubarItem disabled={!canExportPatch} onSelect={() => onExportPatch?.()}>
                Export patch
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger className="h-7 shrink-0 px-2 text-xs max-md:h-10 max-md:px-3">Edit</MenubarTrigger>
            <MenubarContent>
              <MenubarItem disabled={!canUndo} onSelect={() => onUndo?.()}>
                Undo
              </MenubarItem>
              <MenubarItem disabled={!canRedo} onSelect={() => onRedo?.()}>
                Redo
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger className="h-7 shrink-0 px-2 text-xs max-md:h-10 max-md:px-3">Sketch</MenubarTrigger>
            <MenubarContent>
              <MenubarItem
                disabled={!canVerify || isVerifying}
                onSelect={() => onVerify?.()}
                title={verifyDisabledReason}
              >
                <Check />
                {isVerifying ? "Verifying..." : "Verify"}
              </MenubarItem>
              <MenubarItem disabled>Upload firmware — not available</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger className="h-7 shrink-0 px-2 text-xs max-md:h-10 max-md:px-3">Tools</MenubarTrigger>
            <MenubarContent>
              <MenubarItem
                disabled={!canAnalyze || isAnalyzing}
                onSelect={() => onAnalyze()}
                title={analyzeDisabledReason}
              >
                Analyze with AI
              </MenubarItem>
              <MenubarItem disabled={!canPreviewFix} onSelect={() => onPreviewFix?.()}>
                Preview fix
              </MenubarItem>
              <MenubarItem disabled={!canApplyFix} onSelect={() => onApplyFix?.()}>
                Apply fix
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onSelect={() => onOpenSerialMonitor?.()}>
                <Terminal />
                Serial Monitor
              </MenubarItem>
              <MenubarItem onSelect={() => onToggleDiagnostics?.()}>
                Toggle console
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger className="h-7 shrink-0 px-2 text-xs max-md:h-10 max-md:px-3">Help</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onSelect={onOpenVoiceMode}>Voice mode</MenubarItem>
              <MenubarItem disabled>
                Firmware upload is not implemented
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {projects.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 max-w-[7rem] shrink-0 gap-1 px-2 text-xs max-md:h-10 sm:max-w-[9rem]">
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span className="truncate">{activeProject?.name ?? "Project"}</span>
                  <ChevronDown className="h-3 w-3 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Projects
                </DropdownMenuLabel>
                {projects.map((project) => (
                  <DropdownMenuItem key={project.id} onClick={() => onSelectProject?.(project.id)}>
                    <span className="truncate">{project.name}</span>
                  </DropdownMenuItem>
                ))}
                {activeProject && onDeleteProject && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => onDeleteProject(activeProject)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="mr-2 h-3.5 w-3.5" />
                      <span className="truncate">Delete Project...</span>
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}

          {onCreateProject && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2 text-xs max-md:h-10 max-md:min-w-10"
              onClick={onCreateProject}
              aria-label="New Project"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New Project</span>
            </Button>
          )}

          {sessions.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="hidden h-7 max-w-[8rem] gap-1 px-2 text-xs lg:inline-flex">
                  <History className="h-3.5 w-3.5" />
                  <span className="truncate">{activeSession?.title ?? "Sessions"}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {sessions.slice(0, 8).map((session) => (
                  <DropdownMenuItem key={session.id} onClick={() => onSelectSession?.(session.id)}>
                    <span className="truncate">{session.title}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <ThemeToggle />
          <UserButton
            appearance={{
              elements: {
                avatarBox: "h-7 w-7 max-md:h-10 max-md:w-10 rounded-lg ring-1 ring-border",
              },
            }}
          />
        </div>
      </div>

      <div className="flex h-11 min-w-0 items-center gap-1.5 overflow-x-auto max-md:h-12 border-t border-border/70 px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                type="button"
                variant="ghost"
                className={`${solid} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
                disabled={isVerifying}
                // aria-disabled (not disabled) keeps the button tappable, so touch users can
                // learn why Verify is unavailable instead of hitting a dead button.
                aria-disabled={!canVerify || undefined}
                onClick={canVerify ? onVerify : onVerifyUnavailable}
                aria-label={canVerify ? "Verify code with compiler" : "Verify (unavailable)"}
              >
                {isVerifying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                {isVerifying ? "Verifying..." : "Verify"}
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>
            {verifyDisabledReason || "Compile and verify active source code"}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button type="button" variant="ghost" className={gloss} disabled aria-label="Upload firmware (unavailable)">
                <Upload className="h-3.5 w-3.5" />
                Upload
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>Upload unavailable — hardware flashing is not supported</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                type="button"
                variant="ghost"
                className={gloss}
                disabled={!canSave || isSaving}
                onClick={onSave}
                aria-label="Save file to project"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {isSaving ? "Saving..." : "Save"}
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>Save editor changes to the active project</TooltipContent>
        </Tooltip>

        <span className="mx-1 hidden h-5 w-px bg-border sm:block" />

        {onBoardChange && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" className={`${gloss} max-w-[14rem]`}>
                <Cpu className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{boardLabel}</span>
                <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Selected board
              </DropdownMenuLabel>
              {BOARD_TYPES.map((board) => (
                <DropdownMenuItem key={board.value} onClick={() => onBoardChange(board.value)}>
                  <span className={board.value === selectedBoard ? "font-medium" : ""}>{board.label}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className={`${gloss} max-w-[10rem]`}
              onClick={onOpenSerialMonitor}
              aria-label={`Port ${port}`}
            >
              <span className="truncate">{port}</span>
              <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Open Serial Monitor to choose a real Web Serial port</TooltipContent>
        </Tooltip>

        <div className="ml-auto flex items-center gap-1.5">
          {isUploading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
          {onToggleAiPanel && (
            <Button
              type="button"
              variant="ghost"
              className={gloss}
              onClick={onToggleAiPanel}
              aria-pressed={aiPanelOpen}
              aria-label={aiPanelOpen ? "Collapse AI Diagnostics" : "Open AI Diagnostics"}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {aiPanelOpen ? "AI Diagnostics" : "Open AI Diagnostics"}
              </span>
            </Button>
          )}
          <Button type="button" variant="ghost" className={solid} onClick={onOpenSerialMonitor}>
            <Terminal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Serial Monitor</span>
          </Button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".c,.cpp,.h,.hpp,.cc,.cxx,.ino,.py,.log"
        className="hidden"
        aria-label="Upload source file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file && onUploadFile) onUploadFile(file);
          event.target.value = "";
        }}
      />
    </header>
  );
}
