"use client";

import { BotAvatar, type BotAvatarState } from "bot-avatars";
import { useTheme } from "next-themes";

import { usePrefersReducedMotion } from "@/lib/use-prefers-reduced-motion";

interface AIAssistantAvatarProps {
  size?: number;
  state?: BotAvatarState;
  decorative?: boolean;
}

export function AIAssistantAvatar({
  size = 36,
  state = "default",
  decorative = false,
}: AIAssistantAvatarProps) {
  const { resolvedTheme } = useTheme();
  const prefersReducedMotion = usePrefersReducedMotion();
  const isLight = resolvedTheme === "light";

  return (
    <BotAvatar
      type="droid"
      state={state}
      size={size}
      color={isLight ? "#525252" : "#bdbdbd"}
      ink={isLight ? "#f5f5f5" : "#111111"}
      shading="crisp"
      speed={0.75}
      paused={prefersReducedMotion}
      aria-hidden={decorative}
      aria-label={decorative ? undefined : `AI assistant ${state}`}
      className="shrink-0"
    />
  );
}
