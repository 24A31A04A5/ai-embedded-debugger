"use client";

import {
  Code2,
  FileTerminal,
  FolderOpen,
  Plus,
  Sparkles,
  Terminal,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type WorkspaceNavTarget =
  | "workspace"
  | "editor"
  | "compiler"
  | "serial"
  | "history";

const mainNavItems: {
  target: WorkspaceNavTarget;
  label: string;
  icon: typeof Code2;
}[] = [
  { target: "editor", label: "Code editor", icon: Code2 },
  { target: "compiler", label: "Console", icon: FileTerminal },
  { target: "serial", label: "Serial Monitor", icon: Terminal },
];

interface PremiumNavProps {
  className?: string;
  activeSessionCount?: number;
  hasUnsavedChanges?: boolean;
  activeTarget: WorkspaceNavTarget;
  onNavigate: (target: WorkspaceNavTarget) => void;
  onCreateProject?: () => void;
  explorerOpen?: boolean;
  onToggleExplorer?: () => void;
  aiOpen?: boolean;
  onToggleAi?: () => void;
}

export function PremiumNav({
  className,
  activeSessionCount = 0,
  hasUnsavedChanges = false,
  activeTarget,
  onNavigate,
  onCreateProject,
  explorerOpen = false,
  onToggleExplorer,
  aiOpen = false,
  onToggleAi,
}: PremiumNavProps) {
  return (
    <nav
      aria-label="Workspace navigation"
      className={cn(
        "flex h-full w-12 min-w-12 flex-col items-center gap-1 border-r border-border bg-muted/30 px-1.5 py-2",
        className
      )}
    >
      <Tooltip delayDuration={300}>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onToggleExplorer}
            aria-label="File explorer"
            aria-pressed={explorerOpen}
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-lg transition-colors",
              explorerOpen
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:bg-background/80 hover:text-foreground"
            )}
          >
            <FolderOpen className="h-4 w-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">File explorer</TooltipContent>
      </Tooltip>

      <div className="flex w-full flex-col gap-1">
        {mainNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeTarget === item.target;

          return (
            <Tooltip key={item.target} delayDuration={300}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onNavigate(item.target)}
                  aria-label={item.label}
                  aria-pressed={active}
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-background/80 hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{item.label}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>

      {onCreateProject && (
        <Tooltip delayDuration={300}>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onCreateProject}
              aria-label="Create project"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="h-4 w-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Create project</TooltipContent>
        </Tooltip>
      )}

      <div className="mt-auto flex w-full flex-col items-center gap-2 border-t border-border/60 pt-3">
        {activeSessionCount > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="outline"
                className="w-full justify-center px-1 text-[10px] font-mono"
              >
                {activeSessionCount}
              </Badge>
            </TooltipTrigger>
            <TooltipContent side="right">
              {activeSessionCount} active debug session
              {activeSessionCount === 1 ? "" : "s"}
            </TooltipContent>
          </Tooltip>
        )}

        {hasUnsavedChanges && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                role="img"
                aria-label="Unsaved changes"
                className="h-2 w-2 rounded-full bg-foreground"
              />
            </TooltipTrigger>
            <TooltipContent side="right">Unsaved changes</TooltipContent>
          </Tooltip>
        )}

        {onToggleAi && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleAi}
                aria-label="AI diagnostics"
                aria-pressed={aiOpen}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-lg transition-colors",
                  aiOpen
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-background hover:text-foreground"
                )}
              >
                <Sparkles className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">AI diagnostics</TooltipContent>
          </Tooltip>
        )}
      </div>
    </nav>
  );
}
