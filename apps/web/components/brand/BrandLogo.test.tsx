import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BrandLogo } from "./BrandLogo";

describe("BrandLogo", () => {
  it("provides the approved light and dark assets with CSS theme switching", () => {
    const { container } = render(<BrandLogo className="h-8 w-8" />);
    const images = container.querySelectorAll("img");

    expect(images).toHaveLength(2);
    expect(images[0].getAttribute("src")).toContain("embediq-light.png");
    expect(images[0].className).toContain("embediq-logo-light");
    expect(images[1].getAttribute("src")).toContain("embediq-dark.png");
    expect(images[1].className).toContain("embediq-logo-dark");
    expect(images[0].getAttribute("alt")).toBe("");
    expect(images[1].getAttribute("alt")).toBe("");
  });
});
