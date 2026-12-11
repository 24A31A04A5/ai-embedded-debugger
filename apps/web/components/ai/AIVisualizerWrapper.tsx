"use client";

import { useState, useEffect, useCallback } from "react";
import { AIActivityVisualizer, type AIActivityState } from "./AIActivityVisualizer";
import { cn } from "@/lib/utils";

export interface AIVisualizerWrapperProps {
  /** Current analysis state */
  state: AIActivityState;
  /** Whether to show the visualizer (hidden during idle if false) */
  showWhenIdle?: boolean;
  /** Optional progress percentage for streaming state */
  progress?: number;
  /** Custom label */
  label?: string;
  /** Size of the visualizer */
  size?: number;
  /** Show badge/indicator of current state */
  showBadge?: boolean;
  /** Click handler */
  onClick?: () => void;
  /** Class name for wrapper */
  className?: string;
}

const STATE_LABELS: Record<AIActivityState, string> = {
  idle: "Ready",
  analyzing: "Analyzing",
  streaming: "Streaming",
  completed: "Complete",
  error: "Error",
  cancelled: "Cancelled",
};

/**
 * AIVisualizerWrapper - Integrates AIActivityVisualizer with AI analysis lifecycle
 *
 * Features:
 * - State-based visualization with iridescent glass orb
 * - Optional progress indicator for streaming state
 * - Accessibility compliant (prefers-reduced-motion)
 * - Smooth state transitions
 */
export function AIVisualizerWrapper({
  state = "idle",
  showWhenIdle = false,
  progress = 0,
  label,
  size = 64,
  showBadge = true,
  onClick,
  className,
}: AIVisualizerWrapperProps) {
  const [isVisible, setIsVisible] = useState(false);

  // Handle visibility based on state
  useEffect(() => {
    if (state !== "idle") {
      setIsVisible(true);
    } else {
      setIsVisible(showWhenIdle);
    }
  }, [state, showWhenIdle]);

  // Handle click with smooth transition reset
  const handleClick = useCallback(() => {
    onClick?.();
  }, [onClick]);

  if (!isVisible) {
    return null;
  }

  const displayLabel = label ?? (showBadge ? STATE_LABELS[state] : undefined);

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2",
        "transition-all duration-200 ease-out",
        className
      )}
    >
      <AIActivityVisualizer
        state={state}
        size={size}
        progress={progress}
        label={displayLabel}
        onClick={handleClick}
      />
    </div>
  );
}