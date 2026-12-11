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
    // Reset singleton instances between tests to avoid state pollution
    (
      MockSerialConnectionImpl as unknown as {
        instance: MockSerialConnectionImpl | null;
      }
    ).instance = null;
    (
      WebSerialConnection as unknown as {
        instance: WebSerialConnection | null;
      }
    ).instance = null;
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

  it("renders received lines and copies the exact visible log text", async () => {
    const logs = "boot: ready\nsensor: 23 C\n";
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    renderSerialMonitor({ value: logs, isMockMode: false });

    expect(screen.getByRole("log", { name: "Serial log output" }).textContent).toBe(logs);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(logs));
  });

  it("updates the visible output as serial data arrives and clears its shared log value", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    renderSerialMonitor({ onChange });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    const output = screen.getByRole("log", { name: "Serial log output" });
    expect(output.textContent).toContain("ESP32 Boot");
    expect(onChange).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(output.textContent).toBe("");
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(screen.getByRole("button", { name: "Copy" }).hasAttribute("disabled")).toBe(true);
  });

  it("auto-scrolls new output only while the viewer is already at the bottom", () => {
    const view = renderSerialMonitor({
      value: "first line\n",
      isMockMode: false,
    });
    const output = screen.getByRole("log", { name: "Serial log output" });
    Object.defineProperties(output, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 100 },
    });

    view.rerender(
      <TooltipProvider>
        <SerialMonitor value={"first line\nsecond line\n"} isMockMode={false} />
      </TooltipProvider>
    );
    expect(output.scrollTop).toBe(1000);

    output.scrollTop = 100;
    fireEvent.scroll(output);
    view.rerender(
      <TooltipProvider>
        <SerialMonitor value={"first line\nsecond line\nthird line\n"} isMockMode={false} />
      </TooltipProvider>
    );
    expect(output.scrollTop).toBe(100);
  });

  it("labels simulated ports as simulated rather than physical connections", () => {
    vi.useFakeTimers();
    renderSerialMonitor({});

    expect(screen.getByTestId("serial-connection-mode").textContent).toBe("Simulated");
    expect(screen.getByText(/Simulated Espressif USB Serial Port/)).toBeTruthy();
    expect(screen.queryByText(/\(COM\d+\)/)).toBeNull();
  });

  it("disconnects a physical connection when the monitor unmounts", async () => {
    Object.defineProperty(navigator, "serial", {
      configurable: true,
      value: {},
    });
    let receivePhysicalData: WebSerialConnection["onRawData"] | undefined;
    const connect = vi
      .spyOn(WebSerialConnection.prototype, "connect")
      .mockImplementation(async function (this: WebSerialConnection) {
        receivePhysicalData = this.onRawData;
      });
    const disconnect = vi.spyOn(WebSerialConnection.prototype, "disconnect");
    const onChange = vi.fn();
    const view = renderSerialMonitor({ isMockMode: false, onChange });

    fireEvent.click(screen.getByRole("button", { name: "Connect Device" }));
    await waitFor(() => expect(connect).toHaveBeenCalledOnce());
    expect(screen.getByTestId("serial-connection-mode").textContent).toBe("Web Serial");
    await act(async () => {
      receivePhysicalData?.(new TextEncoder().encode("physical boot log\n"));
    });
    expect(screen.getByRole("log", { name: "Serial log output" }).textContent).toBe(
      "physical boot log\n"
    );
    expect(onChange).toHaveBeenLastCalledWith("physical boot log\n");

    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    Reflect.deleteProperty(navigator, "serial");
  });
});
