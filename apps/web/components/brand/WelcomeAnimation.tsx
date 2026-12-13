"use client";

import { BrandLogo } from "./BrandLogo";

interface WelcomeAnimationProps {
  onExited?: () => void;
}

export function WelcomeAnimation({ onExited }: WelcomeAnimationProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="welcome-overlay fixed inset-0 z-[100] items-center justify-center overflow-hidden bg-background px-6"
      onAnimationEnd={(event) => {
        if (
          event.target === event.currentTarget &&
          event.animationName === "welcome-exit"
        ) {
          onExited?.();
        }
      }}
    >
      <div
        aria-hidden="true"
        className="welcome-backdrop pointer-events-none absolute inset-0"
      />

      <div className="welcome-stage relative flex w-full max-w-sm flex-col items-center text-center">
        <div className="relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="welcome-glow pointer-events-none absolute left-1/2 top-1/2 h-[min(18rem,72vw)] w-[min(18rem,72vw)] -translate-x-1/2 -translate-y-1/2 rounded-full"
          />
          <BrandLogo
            priority
            sizes="(max-width: 640px) 60vw, 240px"
            className="welcome-logo relative h-auto w-[min(15rem,60vw)] object-contain"
          />
        </div>

        <div className="mt-5">
          <p className="welcome-title text-2xl font-semibold tracking-[0.14em] text-foreground sm:text-3xl">
            EmbedIQ
          </p>
          <p className="welcome-subtitle mt-1.5 px-2 text-[10px] font-medium tracking-[0.08em] text-muted-foreground sm:text-xs">
            Intelligence Behind Every Circuit.
          </p>
          <div
            aria-hidden="true"
            className="welcome-subtitle mx-auto mt-4 h-px w-14 bg-foreground/40"
          />
        </div>

        <p className="welcome-status mt-5 text-[11px] tracking-wide text-muted-foreground sm:text-xs">
          Initializing workspace…
        </p>
      </div>
    </div>
  );
}
