import { StrictMode } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  isLoaded: true,
  isSignedIn: false,
}));
const motionPreference = vi.hoisted(() => ({
  reduce: false,
}));

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => authState,
}));

import { WelcomeGate } from "./WelcomeGate";

beforeEach(() => {
  authState.isLoaded = true;
  authState.isSignedIn = false;
  motionPreference.reduce = false;
  window.sessionStorage.clear();
  document.documentElement.removeAttribute("data-welcome");
  document.documentElement.style.removeProperty("--welcome-elapsed");
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation(() => ({ matches: motionPreference.reduce }))
  );
});

afterEach(() => {
  document.documentElement.removeAttribute("data-welcome");
  document.documentElement.style.removeProperty("--welcome-elapsed");
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("WelcomeGate", () => {
  it("plays the branded welcome animation after sign-in, including in Strict Mode", () => {
    const { container, rerender } = render(
      <StrictMode>
        <WelcomeGate />
      </StrictMode>
    );

    expect(window.sessionStorage.getItem("aed:welcome")).toBe("pending");
    expect(document.documentElement.hasAttribute("data-welcome")).toBe(false);

    authState.isSignedIn = true;
    rerender(
      <StrictMode>
        <WelcomeGate />
      </StrictMode>
    );

    expect(document.documentElement.getAttribute("data-welcome")).toBe("play");
    expect(window.sessionStorage.getItem("aed:welcome")).toMatch(/^play:/);
    expect(screen.getByText("EmbedIQ")).toBeTruthy();
    expect(
      container.querySelector('img[src*="embediq-light.png"]')
    ).not.toBeNull();
  });

  it("skips the animation when reduced motion is enabled", () => {
    const { rerender } = render(<WelcomeGate />);
    motionPreference.reduce = true;
    authState.isSignedIn = true;
    rerender(<WelcomeGate />);

    expect(document.documentElement.hasAttribute("data-welcome")).toBe(false);
    expect(window.sessionStorage.getItem("aed:welcome")).toBeNull();
  });
});
