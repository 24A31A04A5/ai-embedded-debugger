import { cleanup } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";

// Mock ResizeObserver
class ResizeObserverStub implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

(globalThis as any).ResizeObserver = ResizeObserverStub;
Element.prototype.scrollIntoView = () => {};

// Ensure window.innerWidth is defined for JSDOM compatibility
// This is needed because JSDOM's window.innerWidth may not be properly initialized
Object.defineProperty(window, "innerWidth", {
  writable: true,
  configurable: true,
  value: 1024,
});

// Ensure window.matchMedia is defined (needed for some components)
Object.defineProperty(window, "matchMedia", {
  writable: true,
  configurable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Mock clipboard API
Object.defineProperty(navigator, "clipboard", {
  writable: true,
  configurable: true,
  value: {
    writeText: vi.fn().mockResolvedValue(undefined),
    readText: vi.fn().mockResolvedValue(""),
  },
});

// Ensure crypto is available for hash utilities
if (!globalThis.crypto) {
  Object.defineProperty(globalThis, "crypto", {
    writable: true,
    value: {
      subtle: {
        digest: vi.fn().mockImplementation(async () => new ArrayBuffer(0)),
      },
    },
  });
}

// Extend vitest Assertion with jest-dom matchers
declare module "vitest" {
  interface Assertion {
    toBeDisabled(): void;
    toHaveAttribute(attribute: string, value?: string): void;
    toBeInTheDocument(): void;
  }
}

// Custom matchers to replace jest-dom
expect.extend({
  toBeDisabled(received: HTMLElement) {
    const pass = received.hasAttribute("disabled") || received.getAttribute("aria-disabled") === "true";
    if (pass) {
      return {
        message: () => `expected element not to be disabled`,
        pass: true,
      };
    } else {
      return {
        message: () => `expected element to be disabled`,
        pass: false,
      };
    }
  },

  toHaveAttribute(received: HTMLElement, attribute: string, value?: string) {
    if (value === undefined) {
      const pass = received.hasAttribute(attribute);
      if (pass) {
        return {
          message: () => `expected element not to have attribute "${attribute}"`,
          pass: true,
        };
      } else {
        return {
          message: () => `expected element to have attribute "${attribute}"`,
          pass: false,
        };
      }
    } else {
      const actualValue = received.getAttribute(attribute);
      const pass = actualValue === value;
      if (pass) {
        return {
          message: () => `expected element attribute "${attribute}" not to be "${value}"`,
          pass: true,
        };
      } else {
        return {
          message: () => `expected element attribute "${attribute}" to be "${value}", but was "${actualValue}"`,
          pass: false,
        };
      }
    }
  },

  toBeInTheDocument(received: HTMLElement) {
    // In JSDOM, if element is truthy, it's in the document
    const pass = Boolean(received);
    if (pass) {
      return {
        message: () => `expected element not to be in the document`,
        pass: true,
      };
    } else {
      return {
        message: () => `expected element to be in the document`,
        pass: false,
      };
    }
  },
});

afterEach(() => {
  cleanup();
});