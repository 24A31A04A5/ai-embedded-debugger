import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { theme } = vi.hoisted(() => ({ theme: { value: "light" as string } }));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: theme.value }),
}));

import { ThemeFavicon } from "./ThemeFavicon";

describe("ThemeFavicon", () => {
  afterEach(() => {
    cleanup();
    document.getElementById("embediq-theme-favicon")?.remove();
    theme.value = "light";
  });

  it("switches the browser icon with the selected application theme", () => {
    const { rerender, container } = render(<ThemeFavicon />);
    const link = document.getElementById(
      "embediq-theme-favicon"
    ) as HTMLLinkElement;

    expect(container.childElementCount).toBe(0);
    expect(link.href).toContain("/brand/embediq-icon.png");

    theme.value = "dark";
    rerender(<ThemeFavicon />);

    expect(link.href).toContain("/brand/embediq-icon-dark.png");
  });
});
