import React, { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { WebSerialConnection } from "@/lib/serial-service";
import { DiagnosticTabs, type DiagnosticTab } from "./DiagnosticTabs";

vi.mock("@/components/CodeEditor", () => ({
  CodeEditor: ({ value }: { value: string }) => (
    <pre data-testid="code-editor">{value}</pre>
  ),
}));

const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");

function restoreUrlMethod(
  name: "createObjectURL" | "revokeObjectURL",
  descriptor: PropertyDescriptor | undefined
) {
  if (descriptor) {
    Object.defineProperty(URL, name, descriptor);
  } else {
    Reflect.deleteProperty(URL, name);
  }
}

function DiagnosticTabsHarness({
  initialSerialLogs = "restored boot log\n",
}: {
  initialSerialLogs?: string;
} = {}) {
  const [activeTab, setActiveTab] = useState<DiagnosticTab>("monitor");
  const [serialLogs, setSerialLogs] = useState(initialSerialLogs);
  const [serialLogSources, setSerialLogSources] = useState<
    Array<"simulator" | "physical" | "imported">
  >([]);
  const [includeSerialLogsInAnalysis, setIncludeSerialLogsInAnalysis] =
    useState(false);

  return (
    <TooltipProvider>
      <div className="h-full min-h-0" style={{ height: 480 }}>
        <DiagnosticTabs
          compilerOutput=""
          onCompilerChange={vi.fn()}
          serialLogs={serialLogs}
          onSerialChange={setSerialLogs}
          serialLogSources={serialLogSources}
          onSerialLogSourcesChange={setSerialLogSources}
          includeSerialLogsInAnalysis={includeSerialLogsInAnalysis}
          onIncludeSerialLogsInAnalysisChange={setIncludeSerialLogsInAnalysis}
          isCollapsed={false}
          onToggleCollapse={vi.fn()}
          activeTab={activeTab}
          onActiveTabChange={setActiveTab}
          className="h-full"
        />
      </div>
    </TooltipProvider>
  );
}

describe("DiagnosticTabs serial monitor", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, "serial");
    Reflect.deleteProperty(navigator, "clipboard");
    restoreUrlMethod("createObjectURL", originalCreateObjectURL);
    restoreUrlMethod("revokeObjectURL", originalRevokeObjectURL);
  });

  beforeEach(() => {
    vi.useRealTimers();
  });

  it("keeps restored logs visible through viewport resizing and tab changes", async () => {
    const originalWidth = window.innerWidth;
    render(<DiagnosticTabsHarness />);

    const output = screen.getByRole("log", { name: "Serial log output" });
    expect(output.textContent).toBe("restored boot log\n");

    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("log", { name: "Serial log output" }).textContent).toContain(
      "restored boot log\n"
    );

    const serialTab = screen.getByRole("tab", { name: "Serial and UART logs" });
    fireEvent.mouseDown(serialTab, { button: 0 });
    fireEvent.click(serialTab);
    await waitFor(() =>
      expect(
        screen.getByRole("tab", { name: "Serial and UART logs" }).getAttribute("data-state")
      ).toBe("active")
    );
    const monitorTab = screen.getByRole("tab", { name: "Live serial monitor" });
    fireEvent.mouseDown(monitorTab, { button: 0 });
    fireEvent.click(monitorTab);
    await waitFor(() =>
      expect(
        screen.getByRole("tab", { name: "Live serial monitor" }).getAttribute("data-state")
      ).toBe("active")
    );
    const monitorText = screen.getByRole("log", { name: "Serial log output" }).textContent ?? "";
    expect(monitorText).toContain("restored boot log\n");
    expect(monitorText.match(/ESP32 Boot/g)).toHaveLength(1);

    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: originalWidth,
    });
  });

  it("shares simulator output with UART history and clears both views", async () => {
    vi.useFakeTimers();
    render(<DiagnosticTabsHarness />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(screen.getByRole("log", { name: "Serial log output" }).textContent).toContain(
      "ESP32 Boot"
    );
    expect(screen.getByLabelText("Serial log sources").textContent).toContain("Simulator");

    const serialTab = screen.getByRole("tab", { name: "Serial and UART logs" });
    fireEvent.mouseDown(serialTab, { button: 0 });
    fireEvent.click(serialTab);
    expect(screen.getByTestId("code-editor").textContent).toContain("ESP32 Boot");

    fireEvent.click(screen.getByRole("button", { name: "Clear active log panel" }));
    expect(screen.getByTestId("code-editor").textContent).toBe("");
    expect(screen.getByRole("log", { name: "Serial log output" }).textContent).toBe("");
  });

  it("shares physical Web Serial data with UART history and copies that exact history", async () => {
    vi.useFakeTimers();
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
    const writeText = vi.fn().mockResolvedValue(undefined);
    const createObjectURL = vi.fn().mockReturnValue("blob:serial-history");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const view = render(<DiagnosticTabsHarness initialSerialLogs="" />);

    await act(async () => {
      const combobox = screen.getByRole("combobox", { name: "Serial source mode" });
      fireEvent.change(combobox, { target: { value: "physical" } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Connect Device" }));
    });
    expect(connect).toHaveBeenCalledOnce();

    await act(async () => {
      receivePhysicalData?.(new TextEncoder().encode("CP210x: device booted\n"));
    });

    expect(screen.getByRole("log", { name: "Serial log output" }).textContent).toContain(
      "CP210x: device booted"
    );
    expect(screen.getByLabelText("Serial log sources").textContent).toContain(
      "Physical Web Serial"
    );

    const serialTab = screen.getByRole("tab", { name: "Serial and UART logs" });
    fireEvent.mouseDown(serialTab, { button: 0 });
    fireEvent.click(serialTab);
    expect(screen.getByTestId("code-editor").textContent).toBe("CP210x: device booted\n");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy serial logs" }));
    });
    expect(writeText).toHaveBeenCalledWith("CP210x: device booted\n");
    fireEvent.click(screen.getByRole("button", { name: "Save serial logs" }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    const savedText = await blob.text();
    expect(savedText).toBe("CP210x: device booted\n");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:serial-history");

    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});