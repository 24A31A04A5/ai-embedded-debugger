import { describe, expect, it } from "vitest";

import { boardVerifyUnavailableReason, browserVerifySupportedBoard } from "./browser-verify";

describe("boardVerifyUnavailableReason", () => {
  it("explains why ESP32 cannot verify online", () => {
    const reason = boardVerifyUnavailableReason("esp32", "server compiler disabled");
    expect(reason).toMatch(/ESP32 Verify isn't available online/);
    expect(reason).toMatch(/Arduino IDE/);
  });

  it("covers ESP8266 the same way", () => {
    expect(boardVerifyUnavailableReason("esp8266")).toMatch(/ESP32 Verify/);
  });

  it("uses the server reason for other boards", () => {
    expect(boardVerifyUnavailableReason("stm32", "No STM32 core installed.")).toBe(
      "No STM32 core installed."
    );
    expect(boardVerifyUnavailableReason("stm32")).toMatch(/Only Arduino Uno\/Nano/);
  });

  it("only Uno is a browser-verify board", () => {
    expect(browserVerifySupportedBoard("arduino-uno")).toBe(true);
    expect(browserVerifySupportedBoard("esp32")).toBe(false);
  });
});
