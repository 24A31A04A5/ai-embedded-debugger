import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ESP32_PORT_FILTERS,
  WebSerialConnection,
  MockSerialConnectionImpl,
  type SerialConnectionConfig,
} from "./serial-service";

const config: SerialConnectionConfig = {
  baudRate: 115200,
  dataBits: 8,
  parity: "none",
  stopBits: 1,
  xOnXOff: false,
  filters: ESP32_PORT_FILTERS,
};

afterEach(() => {
  Reflect.deleteProperty(navigator, "serial");
  // Reset singleton for clean tests
  (
    WebSerialConnection as unknown as {
      instance: WebSerialConnection | null;
    }
  ).instance = null;
});

describe("WebSerialConnection", () => {
  it("uses the native picker with supported USB filters and opens at the selected baud rate", async () => {
    const port: SerialPort = {
      readable: new ReadableStream<Uint8Array>(),
      writable: new WritableStream<Uint8Array>(),
      open: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      getInfo: () => ({
        usbVendorId: 0x10c4,
        usbProductId: 0xea60,
        manufacturer: "Silicon Labs",
        product: "CP210x USB to UART Bridge",
      }),
    };
    const requestPort = vi.fn().mockResolvedValue(port);
    Object.defineProperty(navigator, "serial", {
      configurable: true,
      value: { requestPort },
    });

    const connection = WebSerialConnection.getInstance();
    await connection.connect(config);

    expect(requestPort).toHaveBeenCalledWith({
      filters: [
        { usbVendorId: 0x10c4 },
        { usbVendorId: 0x303a },
        { usbVendorId: 0x2341 },
        { usbVendorId: 0x1a86 },
        { usbVendorId: 0x0403 },
      ],
    });
    expect(port.open).toHaveBeenCalledWith({
      baudRate: 115200,
      dataBits: 8,
      parity: "none",
      stopBits: 1,
      xOnXOff: false,
    });
    expect(connection.getState().info?.manufacturer).toBe("Silicon Labs");

    await connection.disconnect();
    expect(port.close).toHaveBeenCalledOnce();
  });

  it("surfaces picker permission denial and leaves the connection disconnected", async () => {
    const requestPort = vi
      .fn()
      .mockRejectedValue(new DOMException("Permission denied", "NotAllowedError"));
    Object.defineProperty(navigator, "serial", {
      configurable: true,
      value: { requestPort },
    });

    const connection = WebSerialConnection.getInstance();
    const onError = vi.fn();
    connection.onError = onError;

    await expect(connection.connect(config)).rejects.toThrow("Permission denied");

    expect(onError).toHaveBeenCalledOnce();
    expect(connection.getState()).toMatchObject({
      info: null,
      isListening: false,
      error: "Permission denied",
    });
  });

  it("returns singleton instance consistently", () => {
    const instance1 = WebSerialConnection.getInstance();
    const instance2 = WebSerialConnection.getInstance();
    expect(instance1).toBe(instance2);
  });
});

describe("MockSerialConnectionImpl", () => {
  beforeEach(() => {
    // Reset singleton before each test
    (
      MockSerialConnectionImpl as unknown as {
        instance: MockSerialConnectionImpl | null;
      }
    ).instance = null;
  });

  afterEach(() => {
    (
      MockSerialConnectionImpl as unknown as {
        instance: MockSerialConnectionImpl | null;
      }
    ).instance = null;
  });

  it("creates singleton instance with config", () => {
    const mockConfig = {
      deviceType: "esp32" as const,
    };

    const connection = MockSerialConnectionImpl.getInstance(mockConfig);
    expect(connection).toBeInstanceOf(MockSerialConnectionImpl);
    expect(connection.getState().info?.manufacturer).toBe("Espressif");
  });

  it("returns same instance when called multiple times", () => {
    const mockConfig = {
      deviceType: "esp32" as const,
    };

    const instance1 = MockSerialConnectionImpl.getInstance(mockConfig);
    const instance2 = MockSerialConnectionImpl.getInstance();
    expect(instance1).toBe(instance2);
  });

  it("supports state change callbacks with unsubscribe", async () => {
    const mockConfig = {
      deviceType: "esp32" as const,
    };

    const connection = MockSerialConnectionImpl.getInstance(mockConfig);
    const stateChangeCallback = vi.fn();

    const unsubscribe = connection.onStateChange(stateChangeCallback);

    connection.start();
    expect(stateChangeCallback).toHaveBeenCalledOnce();

    unsubscribe();
    connection.stop();
    // Should not have been called again after unsubscribe
    expect(stateChangeCallback).toHaveBeenCalledTimes(1);
  });

  it("throws error when getInstance called without config on first call", () => {
    expect(() => {
      MockSerialConnectionImpl.getInstance();
    }).toThrow("MockSerialConnectionImpl requires a config on first instantiation");
  });

  it("supports start/stop state management", () => {
    const mockConfig = {
      deviceType: "esp32" as const,
    };

    const connection = MockSerialConnectionImpl.getInstance(mockConfig);
    expect(connection.getState().isListening).toBe(false);

    connection.start();
    expect(connection.getState().isListening).toBe(true);

    connection.stop();
    expect(connection.getState().isListening).toBe(false);
  });
});
