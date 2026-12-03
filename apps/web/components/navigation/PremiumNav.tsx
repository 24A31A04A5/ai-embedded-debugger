"use client";

import Image from "next/image";
import Link from "next/link";
import {
  Bug,
  Code2,
  FileClock,
  FileTerminal,
  LayoutDashboard,
  Plus,
  Terminal,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/ui/theme-toggle";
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
  icon: typeof LayoutDashboard;
}[] = [
  { target: "workspace", label: "Workspace", icon: LayoutDashboard },
  { target: "editor", label: "Code Editor", icon: Code2 },
  { target: "compiler", label: "Compiler Output", icon: FileTerminal },
  { target: "serial", label: "Serial Monitor", icon: Terminal },
  { target: "history", label: "Project Files & History", icon: FileClock },
];

interface PremiumNavProps {
  className?: string;
  activeSessionCount?: number;
  hasUnsavedChanges?: boolean;
  activeTarget: WorkspaceNavTarget;
  onNavigate: (target: WorkspaceNavTarget) => void;
  onCreateProject?: () => void;
}

export function PremiumNav({
  className,
  activeSessionCount = 0,
  hasUnsavedChanges = false,
  activeTarget,
  onNavigate,
  onCreateProject,
}: PremiumNavProps) {
  return (
    <nav
      aria-label="Workspace navigation"
      className={cn(
        "flex h-full w-[72px] min-w-[72px] flex-col items-center gap-2 border-r border-border/60 bg-background/95 px-2 py-3 backdrop-blur-md",
        className
      )}
    >
      <Tooltip delayDuration={300}>
        <TooltipTrigger asChild>
          <Link
            href="/"
            aria-label="AI Embedded Debugger home"
            className="mb-3 flex h-10 w-full items-center justify-center rounded-lg transition-colors hover:bg-accent"
          >
            <Image
              src="/brand/ai-embedded-debugger-logo.png"
              alt=""
              width={1536}
              height={1024}
              sizes="36px"
              className="h-8 w-auto max-w-[48px] object-contain"
            />
          </Link>
        </TooltipTrigger>
        <TooltipContent side="right">AI Embedded Debugger</TooltipContent>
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
                    "flex h-10 w-full items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:bg-accent/70 hover:text-foreground"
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
              className="flex h-10 w-full items-center justify-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/workspace"
              aria-label="Workspace"
              className="flex h-9 w-full items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Bug className="h-4 w-4" />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right">AI Debugger workspace</TooltipContent>
        </Tooltip>

        <ThemeToggle />
      </div>
    </nav>
  );
}
