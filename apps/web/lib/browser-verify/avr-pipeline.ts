/**
 * Pure helpers for the in-browser Arduino Uno compiler (avr-gcc 7.3.0 built as WebAssembly).
 * No DOM or worker globals here, so these are unit-tested in Node/jsdom.
 */

export type AvrDiagnostic = {
  file: string;
  line: number | null;
  column: number | null;
  severity: "error" | "warning" | "note" | "info";
  message: string;
};

export type CompileRequest = { id: number; filename: string; source: string };
export type CompileStage = "download" | "compile" | "assemble" | "link" | "hex";
export type WorkerMessage =
  | { id: number; type: "progress"; stage: CompileStage }
  | {
      id: number;
      type: "result";
      success: boolean;
      stage: CompileStage;
      stderr: string;
      programBytes: number | null;
      ramBytes: number | null;
      libraries: string[];
      durationMs: number;
    }
  | { id: number; type: "fatal"; message: string };

export const AVR_TOOLCHAIN_VERSION = "v1";
export const AVR_TOOLCHAIN_BASE = `/toolchains/avr-gcc-wasm/${AVR_TOOLCHAIN_VERSION}`;
export const AVR_TOOLCHAIN_LABEL = "avr-gcc 7.3.0 (WebAssembly, runs in your browser)";
export const UNO_FQBN = "arduino:avr:uno";
export const UNO_MAX_PROGRAM_BYTES = 32256;
export const UNO_MAX_RAM_BYTES = 2048;

/** Libraries precompiled into the toolchain's sysroot (manifest.json of release v1). */
export const BUNDLED_LIBRARIES = [
  "Wire",
  "SPI",
  "SoftwareSerial",
  "EEPROM",
  "Servo",
  "Adafruit_NeoPixel",
  "HCSR04",
] as const;
/** EEPROM is header-only in this release, so it has no archive to link. */
const LIBRARIES_WITH_ARCHIVE = new Set(["Wire", "SPI", "SoftwareSerial", "Servo", "Adafruit_NeoPixel", "HCSR04"]);

const SKETCH_NAME_RE = /^[A-Za-z0-9_.\- ]{1,128}$/;

export function sanitizeSketchName(name: string): string {
  const base = name.split(/[\\/]/).pop() || "sketch.ino";
  return SKETCH_NAME_RE.test(base) && !base.includes('"') ? base : "sketch.ino";
}

/**
 * Arduino-style .ino preprocessing: include Arduino.h, add prototypes for top-level functions
 * and keep line numbers pointing at the user's file through #line directives.
 */
export function inoToCpp(name: string, src: string): string {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const protos: { line: number; text: string }[] = [];
  const defRe =
    /^\s*((?:static\s+|inline\s+)*[A-Za-z_][\w:<>,\s*&]*?[\s*&]+)([A-Za-z_]\w*)\s*\(([^;{}]*)\)\s*(?:const\s*)?\{/;
  let depth = 0;
  let firstFn = -1;
  let inBlockComment = false;
  lines.forEach((ln, i) => {
    if (depth === 0 && !inBlockComment) {
      const m = ln.match(defRe);
      if (m && !/^\s*(if|for|while|switch|return|else|do)\b/.test(ln)) {
        protos.push({ line: i + 1, text: `${m[1].trim()} ${m[2]}(${m[3].trim()});` });
        if (firstFn < 0) firstFn = i;
      }
    }
    let code = ln;
    if (inBlockComment) {
      const end = code.indexOf("*/");
      if (end < 0) return;
      code = code.slice(end + 2);
      inBlockComment = false;
    }
    code = code
      .replace(/\/\*.*?\*\//g, "")
      .replace(/\/\/.*$/, "")
      .replace(/"(?:\\.|[^"\\])*"/g, '""')
      .replace(/'(?:\\.|[^'\\])*'/g, "''");
    const open = code.indexOf("/*");
    if (open >= 0) {
      code = code.slice(0, open);
      inBlockComment = true;
    }
    for (const ch of code) depth += ch === "{" ? 1 : ch === "}" ? -1 : 0;
  });
  if (firstFn < 0) firstFn = lines.length;
  const out = ["#include <Arduino.h>", `#line 1 "${name}"`];
  lines.slice(0, firstFn).forEach((l) => out.push(l));
  for (const p of protos) out.push(`#line ${p.line} "${name}"`, p.text);
  out.push(`#line ${firstFn + 1} "${name}"`);
  lines.slice(firstFn).forEach((l) => out.push(l));
  return out.join("\n") + "\n";
}

export function detectLibraries(src: string): string[] {
  return BUNDLED_LIBRARIES.filter((lib) =>
    new RegExp(`#\\s*include\\s*[<"]${lib}\\.h[>"]`).test(src)
  );
}

export function cc1plusArgs(libraries: string[], { warnings = true } = {}): string[] {
  return [
    "-quiet",
    "-nostdinc",
    "-isystem", "/sys/sysroot/lib/gcc/avr/7.3.0/include",
    "-isystem", "/sys/sysroot/lib/gcc/avr/7.3.0/include-fixed",
    "-isystem", "/sys/sysroot/avr/include",
    "-D__AVR_ATmega328P__",
    "-D__AVR_DEVICE_NAME__=atmega328p",
    "-DF_CPU=16000000L",
    "-DARDUINO=10607",
    "-DARDUINO_AVR_UNO",
    "-DARDUINO_ARCH_AVR",
    "-I/sys/arduino/core",
    "-I/sys/arduino/variant",
    ...libraries.map((l) => `-I/sys/arduino/libraries/${l}`),
    "/w/sketch.cpp",
    "-mn-flash=1",
    "-mno-skip-bug",
    "-mmcu=avr5",
    "-Os",
    "-std=gnu++11",
    "-fpermissive",
    "-fno-exceptions",
    "-ffunction-sections",
    "-fdata-sections",
    "-fno-threadsafe-statics",
    "-Wno-error=narrowing",
    "-fno-rtti",
    "-fno-enforce-eh-specs",
    ...(warnings ? ["-Wall", "-Wextra"] : []),
    "-o", "/w/sketch.s",
  ];
}

export const AS_ARGS = ["-mmcu=avr5", "-mno-skip-bug", "-o", "/w/sketch.o", "/w/sketch.s"];

export function ldArgs(libraries: string[]): string[] {
  return [
    "-mavr5",
    "-Tdata", "0x800100",
    "-T", "/sys/sysroot/avr/lib/ldscripts/avr5.xn",
    "--gc-sections",
    "-o", "/w/sketch.elf",
    "/sys/sysroot/avr/lib/avr5/crtatmega328p.o",
    "/w/sketch.o",
    ...libraries.filter((l) => LIBRARIES_WITH_ARCHIVE.has(l)).map((l) => `/sys/arduino/libraries/${l}.a`),
    "/sys/arduino/core.a",
    "-L/sys/sysroot/lib/gcc/avr/7.3.0/avr5",
    "-L/sys/sysroot/avr/lib/avr5",
    "--start-group", "-lgcc", "-lm", "-lc", "-latmega328p", "--end-group",
  ];
}

export const OBJCOPY_ARGS = ["-O", "ihex", "-R", ".eeprom", "/w/sketch.elf", "/w/sketch.hex"];

const GCC_DIAG_RE = /^(.+?):(\d+):(?:(\d+):)?\s+(fatal error|error|warning|note):\s+(.*)$/;
const LD_UNDEFINED_RE = /undefined reference to [`'](.+?)'/;

/** Parse genuine gcc/binutils stderr into structured diagnostics (nothing is synthesized). */
export function parseGccDiagnostics(stderr: string, sketchName: string): AvrDiagnostic[] {
  const out: AvrDiagnostic[] = [];
  for (const raw of stderr.split("\n")) {
    const line = raw.trimEnd();
    if (!line) continue;
    const m = line.match(GCC_DIAG_RE);
    if (m) {
      const sev = m[4] === "fatal error" ? "error" : (m[4] as AvrDiagnostic["severity"]);
      out.push({
        file: m[1].startsWith("/w/") ? sketchName : m[1],
        line: Number(m[2]),
        column: m[3] ? Number(m[3]) : null,
        severity: sev,
        message: m[5],
      });
      continue;
    }
    const u = line.match(LD_UNDEFINED_RE);
    if (u) {
      out.push({ file: sketchName, line: null, column: null, severity: "error", message: `undefined reference to '${u[1]}'` });
    }
  }
  return out;
}

/** True when a missing header is a library the browser toolchain does not bundle. */
export function missingLibraryHeader(diags: AvrDiagnostic[]): string | null {
  for (const d of diags) {
    const m = d.message.match(/^([\w./-]+\.h): No such file or directory/);
    if (m) return m[1];
  }
  return null;
}

/** Section sizes from the ELF section headers, like avr-size -A (program = .text + .data). */
export function elfSizes(elf: Uint8Array): { programBytes: number; ramBytes: number } {
  const dv = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  if (dv.getUint32(0, false) !== 0x7f454c46) throw new Error("not an ELF file");
  const shoff = dv.getUint32(32, true);
  const shentsize = dv.getUint16(46, true);
  const shnum = dv.getUint16(48, true);
  const shstrndx = dv.getUint16(50, true);
  const strOff = dv.getUint32(shoff + shstrndx * shentsize + 16, true);
  const sec: Record<string, number> = {};
  for (let i = 0; i < shnum; i++) {
    const b = shoff + i * shentsize;
    let n = "";
    let p = strOff + dv.getUint32(b, true);
    while (elf[p]) n += String.fromCharCode(elf[p++]);
    sec[n] = dv.getUint32(b + 20, true);
  }
  const text = sec[".text"] ?? 0;
  const data = sec[".data"] ?? 0;
  const bss = sec[".bss"] ?? 0;
  return { programBytes: text + data, ramBytes: data + bss };
}

export function isGzip(buf: Uint8Array): boolean {
  return buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b;
}

/** Minimal ustar reader (regular files and directories, with the ustar prefix field). */
export function untar(buf: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  const str = (o: number, n: number) => dec.decode(buf.subarray(o, o + n)).replace(/\0[\s\S]*$/, "");
  let off = 0;
  let longName: string | null = null;
  while (off + 512 <= buf.length) {
    const name = str(off, 100);
    if (!name) break;
    const size = parseInt(str(off + 124, 12).trim() || "0", 8);
    const type = String.fromCharCode(buf[off + 156] || 48);
    const prefix = str(off + 345, 155);
    let full = longName ?? (prefix ? `${prefix}/${name}` : name);
    longName = null;
    const body = buf.subarray(off + 512, off + 512 + size);
    if (type === "L") {
      longName = dec.decode(body).replace(/\0[\s\S]*$/, "");
    } else if (type === "0" || type === "\0") {
      full = full.replace(/^\.\//, "");
      files.set(full, body.slice());
    }
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

export function friendlyRuntimeError(err: unknown): string {
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  if (/out of memory|Cannot enlarge memory|RangeError.*(Memory|allocation)|OOM/i.test(msg)) {
    return "Your browser ran out of memory for the in-browser compiler (it needs about 300 MB). Close other tabs or verify on a desktop browser.";
  }
  if (/WebAssembly/i.test(msg) && /CompileError|LinkError|not supported/i.test(msg)) {
    return "This browser could not start the WebAssembly compiler. Use a current Chrome, Edge, Firefox or Safari.";
  }
  return `The in-browser compiler stopped unexpectedly (${msg.slice(0, 200)}).`;
}
