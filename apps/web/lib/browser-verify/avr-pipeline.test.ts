import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import {
  detectLibraries,
  elfSizes,
  friendlyRuntimeError,
  inoToCpp,
  isGzip,
  ldArgs,
  missingLibraryHeader,
  parseGccDiagnostics,
  sanitizeSketchName,
  untar,
} from "./avr-pipeline";
import { browserVerifyFileIssue, browserVerifySupportedBoard, buildVerifyResponse } from "./browser-verify";

describe("inoToCpp", () => {
  it("adds Arduino.h, prototypes and #line directives that map back to the sketch", () => {
    const src = "int value = 1;\n\nvoid setup() {\n  helper(2);\n}\n\nint helper(int x) {\n  return x;\n}\n";
    const cpp = inoToCpp("blink.ino", src);
    expect(cpp.startsWith('#include <Arduino.h>\n#line 1 "blink.ino"\nint value = 1;')).toBe(true);
    expect(cpp).toContain('#line 3 "blink.ino"\nvoid setup();');
    expect(cpp).toContain('#line 7 "blink.ino"\nint helper(int x);');
    expect(cpp).toContain('#line 3 "blink.ino"\nvoid setup() {');
  });

  it("ignores braces in strings and comments and control statements", () => {
    const src = 'void loop() {\n  Serial.println("{");\n  /* } */\n  if (x) {\n  }\n}\nvoid after() {}\n';
    const cpp = inoToCpp("s.ino", src);
    expect(cpp).toContain("void after();");
    expect(cpp).not.toContain("if (x);");
  });
});

describe("diagnostics", () => {
  it("parses genuine gcc output into structured diagnostics", () => {
    const stderr = [
      "err_undeclared.ino: In function 'void loop()':",
      "err_undeclared.ino:7:18: error: 'valu' was not declared in this scope",
      "err_undeclared.ino:7:18: note: suggested alternative: 'value'",
      "s.ino:3:1: warning: unused variable 'x' [-Wunused-variable]",
    ].join("\n");
    const d = parseGccDiagnostics(stderr, "err_undeclared.ino");
    expect(d).toEqual([
      { file: "err_undeclared.ino", line: 7, column: 18, severity: "error", message: "'valu' was not declared in this scope" },
      { file: "err_undeclared.ino", line: 7, column: 18, severity: "note", message: "suggested alternative: 'value'" },
      { file: "s.ino", line: 3, column: 1, severity: "warning", message: "unused variable 'x' [-Wunused-variable]" },
    ]);
  });

  it("maps fatal errors and linker undefined references", () => {
    const d = parseGccDiagnostics(
      "s.ino:1:10: fatal error: DHT.h: No such file or directory\n/w/sketch.o: In function `loop':\nsketch.cpp:(.text+0x8): undefined reference to `missing()'\n",
      "s.ino"
    );
    expect(d[0]).toMatchObject({ severity: "error", line: 1, message: "DHT.h: No such file or directory" });
    expect(d[1]).toMatchObject({ severity: "error", line: null, message: "undefined reference to 'missing()'" });
    expect(missingLibraryHeader(d)).toBe("DHT.h");
  });

  it("never reports success for a failed compile and explains unbundled libraries", () => {
    const res = buildVerifyResponse(
      {
        id: 1,
        type: "result",
        success: false,
        stage: "compile",
        stderr: "s.ino:1:10: fatal error: DHT.h: No such file or directory\n",
        programBytes: null,
        ramBytes: null,
        libraries: [],
        durationMs: 900,
      },
      "s.ino"
    );
    expect(res.success).toBe(false);
    expect(res.available).toBe(true);
    expect(res.program_bytes).toBeNull();
    expect(res.compiler_output).toContain("DHT.h is not available in the in-browser compiler");
  });

  it("reports sizes for a successful build and labels them as non-LTO", () => {
    const res = buildVerifyResponse(
      { id: 1, type: "result", success: true, stage: "hex", stderr: "", programBytes: 1058, ramBytes: 9, libraries: [], durationMs: 1000 },
      "blink.ino"
    );
    expect(res.success).toBe(true);
    expect(res.fqbn).toBe("arduino:avr:uno");
    expect(res.compiler_output).toContain("Sketch uses 1058 bytes (3%) of program storage space. Maximum is 32256 bytes.");
    expect(res.compiler_output).toContain("does not use link-time optimisation");
  });
});

describe("helpers", () => {
  it("detects only bundled libraries and links only those with archives", () => {
    expect(detectLibraries('#include <Wire.h>\n#include "EEPROM.h"\n#include <DHT.h>')).toEqual(["Wire", "EEPROM"]);
    const args = ldArgs(["Wire", "EEPROM"]);
    expect(args).toContain("/sys/arduino/libraries/Wire.a");
    expect(args).not.toContain("/sys/arduino/libraries/EEPROM.a");
  });

  it("sanitizes sketch names used in #line directives", () => {
    expect(sanitizeSketchName("dir/blink.ino")).toBe("blink.ino");
    expect(sanitizeSketchName('bad"name.ino')).toBe("sketch.ino");
  });

  it("limits browser verify to Uno .ino/.cpp", () => {
    expect(browserVerifySupportedBoard("arduino-uno")).toBe(true);
    expect(browserVerifySupportedBoard("esp32")).toBe(false);
    expect(browserVerifyFileIssue("main.ino")).toBeNull();
    expect(browserVerifyFileIssue("x.c")).not.toBeNull();
  });

  it("reads ustar archives and detects gzip", () => {
    const header = new Uint8Array(512);
    const enc = new TextEncoder();
    header.set(enc.encode("arduino/core/Arduino.h"), 0);
    header.set(enc.encode("00000000005\0"), 124);
    header[156] = 48;
    const body = new Uint8Array(512);
    body.set(enc.encode("hello"));
    const tar = new Uint8Array([...header, ...body, ...new Uint8Array(1024)]);
    const files = untar(tar);
    expect(new TextDecoder().decode(files.get("arduino/core/Arduino.h"))).toBe("hello");
    expect(isGzip(new Uint8Array(gzipSync(Buffer.from("x"))))).toBe(true);
    expect(isGzip(tar)).toBe(false);
  });

  it("reads ELF section sizes and rejects non-ELF input", () => {
    expect(() => elfSizes(new Uint8Array(64))).toThrow("not an ELF file");
  });

  it("explains out-of-memory failures", () => {
    expect(friendlyRuntimeError(new RangeError("WebAssembly.Memory(): could not allocate memory"))).toContain("ran out of memory");
    expect(friendlyRuntimeError(new Error("Aborted(OOM)"))).toContain("ran out of memory");
  });
});
