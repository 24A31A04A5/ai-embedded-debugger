"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";

export function ThemeFavicon() {
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (resolvedTheme !== "light" && resolvedTheme !== "dark") return;

    let link = document.querySelector<HTMLLinkElement>(
      "link#embediq-theme-favicon"
    );
    if (!link) {
      link = document.createElement("link");
      link.id = "embediq-theme-favicon";
      link.rel = "icon";
      link.type = "image/png";
      link.sizes = "256x256";
      document.head.appendChild(link);
    }

    link.href =
      resolvedTheme === "dark"
        ? "/brand/embediq-icon-dark.png"
        : "/brand/embediq-icon.png";
  }, [resolvedTheme]);

  return null;
}
