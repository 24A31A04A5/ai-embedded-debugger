"use client";

import { useEffect, useState, useRef } from "react";
import { usePrefersReducedMotion } from "@/lib/use-prefers-reduced-motion";
import { useTheme } from "next-themes";

export type AIActivityState = "idle" | "analyzing" | "streaming" | "completed" | "error" | "cancelled";

interface AIActivityVisualizerProps {
  state: AIActivityState;
  size?: number;
  className?: string;
  /** Optional progress percentage (0-100) for streaming state */
  progress?: number;
  /** Optional label to display below the visualizer */
  label?: string;
  /** Whether to show a badge indicator (for compatibility) */
  showBadge?: boolean;
  /** Callback when user clicks the visualizer */
  onClick?: () => void;
}

const IRIDESCENT_COLORS = {
  idle: "hsl(200 100% 50%)",
  analyzing: "hsl(200 100% 70%)",
  streaming: "hsl(280 100% 70%)",
  completed: "hsl(140 60% 55%)",
  error: "hsl(0 80% 60%)",
  cancelled: "hsl(40 100% 50%)",
} as const;

const WAVE_PHASE_COLORS = {
  idle: ["hsl(200 100% 50%)", "hsl(220 100% 60%)", "hsl(200 100% 50%)"] as const,
  analyzing: ["hsl(200 100% 70%)", "hsl(220 100% 80%)", "hsl(200 100% 70%)"] as const,
  streaming: ["hsl(280 100% 70%)", "hsl(300 100% 80%)", "hsl(280 100% 70%)"] as const,
  completed: ["hsl(140 60% 65%)", "hsl(160 60% 70%)", "hsl(140 60% 65%)"] as const,
  error: ["hsl(0 80% 65%)", "hsl(10 90% 70%)", "hsl(0 80% 65%)"] as const,
  cancelled: ["hsl(40 100% 65%)", "hsl(50 100% 70%)", "hsl(40 100% 65%)"] as const,
} as const;

// Glass surface blur based on state
const GLASS_OPACITY = {
  idle: 0.45,
  analyzing: 0.55,
  streaming: 0.6,
  completed: 0.5,
  error: 0.5,
  cancelled: 0.45,
} as const;

export function AIActivityVisualizer({
  state = "idle",
  size = 64,
  className = "",
  progress = 0,
  label,
  onClick,
}: AIActivityVisualizerProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";

  // Generate wave paths with iridescent coloring
  type WavePath = { d: string; colors: readonly [string, string, string] };
  const [wavePaths, setWavePaths] = useState<WavePath[]>([]);

  // Store animation frame ID for cleanup (used for future interactive enhancements)
  const animationFrameIdRef = useRef<number | undefined>(undefined);

  // Generate SVG wave paths
  useEffect(() => {
    const paths: WavePath[] = [];

    for (let i = 0; i < 3; i++) {
      const waveHeight = 12 * (i + 1);
      const pathD = `M0,${waveHeight} Q${size / 2},${waveHeight + 6} ${size},${waveHeight} L${size},${size} L0,${size} Z`;
      paths.push({
        d: pathD,
        colors: WAVE_PHASE_COLORS[state],
      });
    }

    setWavePaths(paths);
  }, [state, size]);

  // Cleanup animation on unmount (mounted state is just for SSR safety)
  // Use a stable reference to the ref's current value for cleanup
  useEffect(() => {
    const frameId = animationFrameIdRef.current;
    return () => {
      if (frameId !== undefined) {
        cancelAnimationFrame(frameId);
      }
    };
  }, []);

  const handleAnimationEnd = () => {
    // Animation is handled via CSS, this is just for future interactive enhancements
    // Store frame ID if needed for interactive enhancements
  };

  const glassBg = isLight
    ? `oklch(1 0 0 / ${GLASS_OPACITY[state]})`
    : `oklch(0.15 0 0 / ${GLASS_OPACITY[state]})`;

  const glassBorder = isLight
    ? `oklch(0.3 0 0 / 0.15)`
    : `oklch(0.7 0 0 / 0.25)`;

  const gradientId = "orbGradient";

  return (
    <div
      className={`ai-activity-visualizer ${onClick ? 'cursor-pointer' : ''} ${className}`}
      onClick={onClick}
      style={{ "--orb-size": `${size}px` } as React.CSSProperties}
      onAnimationEnd={handleAnimationEnd}
    >
      <div
        className="ai-glass-surface"
        style={{
          background: glassBg,
          border: `1px solid ${glassBorder}`,
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
        }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="ai-orb-core ai-orb-spin"
          style={{ animationDelay: prefersReducedMotion ? "0ms" : undefined }}
          data-state={state}
        >
          <defs>
            <radialGradient id={gradientId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={IRIDESCENT_COLORS[state]} stopOpacity="0.9" />
              <stop offset="50%" stopColor="#ffffff" stopOpacity="0.4" />
              <stop offset="100%" stopColor={IRIDESCENT_COLORS[state]} stopOpacity="0.2" />
            </radialGradient>
            {/* Wave-specific gradients for iridescence */}
            {wavePaths.map((wave, i) => (
              <linearGradient key={`wave-grad-${i}`} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor={wave.colors[0]} stopOpacity="0.6" />
                <stop offset="50%" stopColor={wave.colors[1]} stopOpacity="0.8" />
                <stop offset="100%" stopColor={wave.colors[2]} stopOpacity="0.6" />
              </linearGradient>
            ))}
          </defs>

          {/* Iridescent wave layers - animated */}
          {wavePaths.map((wave, i) => (
            <path
              key={`wave-${i}`}
              d={wave.d}
              fill={`url(#wave-grad-${i})`}
              className="ai-wave-layer ai-wave-drift"
              style={{
                animationDelay: prefersReducedMotion ? "0ms" : `${i * 200}ms`,
                animationDuration: prefersReducedMotion ? "0ms" : "4s"
              }}
            />
          ))}

          {/* Core orb */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={size * 0.25}
            fill={`url(#${gradientId})`}
            className="ai-orb-glow"
            style={{
              animation: prefersReducedMotion ? "none" : `ai-glow-pulse 3s ease-in-out infinite`
            }}
          />

          {/* State indicator overlay */}
          {state === "analyzing" && !prefersReducedMotion && (
            <path
              d={`M${size * 0.4} ${size * 0.4} L${size * 0.6} ${size * 0.4} L${size * 0.6} ${size * 0.6} Z`}
              fill="rgba(255,255,255,0.3)"
              className="ai-state-indicator"
            />
          )}

          {/* Progress indicator for streaming */}
          {state === "streaming" && progress > 0 && (
            <g>
              <circle
                cx={size / 2}
                cy={size / 2}
                r={size * 0.35}
                fill="none"
                stroke="hsl(280 100% 80% / 0.3)"
                strokeWidth={size * 0.05}
              />
              <circle
                cx={size / 2}
                cy={size / 2}
                r={size * 0.35}
                fill="none"
                stroke="hsl(280 100% 70%)"
                strokeWidth={size * 0.05}
                strokeDasharray={`${2 * Math.PI * size * 0.35 * progress / 100}`}
                strokeDashoffset={`${2 * Math.PI * size * 0.35 * (1 - progress / 100)}`}
                className="ai-progress-ring"
                style={{
                  transition: prefersReducedMotion ? "none" : "stroke-dasharray 0.5s ease-out",
                }}
              />
            </g>
          )}
        </svg>

        {/* Glass surface reflection overlay */}
        <div
          className="ai-reflection-overlay"
          style={{
            background: isLight
              ? "linear-gradient(135deg, rgba(255,255,255,0.2) 0%, transparent 50%)"
              : "linear-gradient(135deg, rgba(255,255,255,0.05) 0%, transparent 50%)",
            borderRadius: "calc(var(--orb-size) * 0.5)",
          }}
        />
      </div>

      {/* State label */}
      {label && (
        <div className="ai-state-label text-xs text-muted-foreground mt-1.5">
          {label}
        </div>
      )}
    </div>
  );
}