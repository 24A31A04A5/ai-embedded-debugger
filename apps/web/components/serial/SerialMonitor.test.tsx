import React, { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SerialMonitor } from "./SerialMonitor";
import {
  MockSerialConnectionImpl,
  WebSerialConnection,
} from "@/lib/serial-service";
import { TooltipProvider } from "@/components/ui/tooltip";

function renderSerialMonitor(
  props: React.ComponentProps<typeof SerialMonitor>
) {
  return render(
    <TooltipProvider>
      <SerialMonitor {...props} />
    </TooltipProvider>
  );
}

describe("SerialMonitor lifecycle", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps the mock connection stable across rerenders and cleans it up in Strict Mode", async () => {
    vi.useFakeTimers();
    const start = vi.spyOn(MockSerialConnectionImpl.prototype, "start");
    const disconnect = vi.spyOn(MockSerialConnectionImpl.prototype, "disconnect");
    const firstOnChange = vi.fn();
    const latestOnChange = vi.fn();

    const view = render(
      <StrictMode>
        <TooltipProvider>
          <SerialMonitor onChange={firstOnChange} />
        </TooltipProvider>
      </StrictMode>
    );

    expect(screen.getByText("Active")).toBeTruthy();
    expect(start).toHaveBeenCalledTimes(2);

    view.rerender(
      <StrictMode>
        <TooltipProvider>
          <SerialMonitor onChange={latestOnChange} />
        </TooltipProvider>
      </StrictMode>
    );
    expect(start).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(latestOnChange).toHaveBeenCalled();

    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(2);
    const callsBeforeAdvancing = latestOnChange.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(latestOnChange).toHaveBeenCalledTimes(callsBeforeAdvancing);
  });

  it("reflects mock start/stop state changes and stops emitting after unmount", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const view = renderSerialMonitor({ onChange });

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByText("Idle")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByText("Active")).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(onChange).toHaveBeenCalled();

    view.unmount();
    const callsBeforeAdvancing = onChange.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(onChange).toHaveBeenCalledTimes(callsBeforeAdvancing);
  });

  it("disconnects a physical connection when the monitor unmounts", async () => {
    Object.defineProperty(navigator, "serial", {
      configurable: true,
      value: {},
    });
    const connect = vi
      .spyOn(WebSerialConnection.prototype, "connect")
      .mockResolvedValue();
    const disconnect = vi.spyOn(WebSerialConnection.prototype, "disconnect");
    const view = renderSerialMonitor({ isMockMode: false });

    fireEvent.click(screen.getByRole("button", { name: "Connect Device" }));
    await waitFor(() => expect(connect).toHaveBeenCalledOnce());

    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    Reflect.deleteProperty(navigator, "serial");
  });
});
