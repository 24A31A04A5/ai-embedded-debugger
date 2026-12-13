/**
 * Web Worker that compiles an Arduino Uno sketch with the real avr-gcc 7.3.0 toolchain built as
 * WebAssembly (startabit/avr-gcc-wasm v1, GPL-3.0). Runs entirely in the user's browser; the
 * server never executes a compiler. Every diagnostic comes from the compiler's own stderr.
 */
import {
  AS_ARGS,
  AVR_TOOLCHAIN_BASE,
  OBJCOPY_ARGS,
  cc1plusArgs,
  detectLibraries,
  elfSizes,
  friendlyRuntimeError,
  inoToCpp,
  isGzip,
  ldArgs,
  sanitizeSketchName,
  untar,
  type CompileRequest,
  type WorkerMessage,
} from "./avr-pipeline";

type ToolName = "cc1plus" | "as" | "ld" | "objcopy";

type EmscriptenFS = {
  mkdirTree(path: string): void;
  writeFile(path: string, data: Uint8Array | string): void;
  readFile(path: string): Uint8Array;
  analyzePath(path: string): { exists: boolean };
};
type EmscriptenModule = { FS: EmscriptenFS; callMain(args: string[]): number | undefined };
type ToolFactory = (opts: Record<string, unknown>) => Promise<EmscriptenModule>;

const ctx = self as unknown as {
  postMessage(message: WorkerMessage): void;
  onmessage: ((event: MessageEvent<CompileRequest>) => void) | null;
};

const factories = new Map<ToolName, ToolFactory>();
const wasmModules = new Map<ToolName, WebAssembly.Module>();
let sysroot: Map<string, Uint8Array> | null = null;

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) throw new Error(`Toolchain file unavailable (${res.status}): ${url.split("/").pop()}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function gunzip(buf: Uint8Array): Promise<Uint8Array> {
  if (!isGzip(buf)) return buf; // the CDN may already have decoded it
  const stream = new Blob([buf as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function loadTool(name: ToolName): Promise<void> {
  if (factories.has(name) && wasmModules.has(name)) return;
  const [mod, wasm] = await Promise.all([
    import(/* webpackIgnore: true */ `${self.location.origin}${AVR_TOOLCHAIN_BASE}/${name}.mjs`) as Promise<{
      default: ToolFactory;
    }>,
    fetchBytes(`${AVR_TOOLCHAIN_BASE}/${name}.wasm.gz`).then(gunzip),
  ]);
  factories.set(name, mod.default);
  wasmModules.set(name, await WebAssembly.compile(wasm as BufferSource));
}

async function ensureToolchain(): Promise<void> {
  if (!sysroot) {
    sysroot = untar(await gunzip(await fetchBytes(`${AVR_TOOLCHAIN_BASE}/sysroot.tar.gz`)));
  }
  await Promise.all((["cc1plus", "as", "ld", "objcopy"] as ToolName[]).map(loadTool));
}

function mountSysroot(fs: EmscriptenFS): void {
  for (const [p, data] of sysroot ?? []) {
    const full = `/sys/${p}`;
    fs.mkdirTree(full.slice(0, full.lastIndexOf("/")));
    fs.writeFile(full, data);
  }
}

async function runTool(
  name: ToolName,
  args: string[],
  inputs: Record<string, Uint8Array | string>,
  withSysroot: boolean
): Promise<{ code: number; stderr: string; read: (p: string) => Uint8Array | null }> {
  let stderr = "";
  const wasmModule = wasmModules.get(name)!;
  const instance = await factories.get(name)!({
    noInitialRun: true,
    print: () => undefined,
    printErr: (t: string) => {
      if (stderr.length < 200_000) stderr += `${t}\n`;
    },
    instantiateWasm: (
      imports: WebAssembly.Imports,
      done: (inst: WebAssembly.Instance, mod: WebAssembly.Module) => void
    ) => {
      void WebAssembly.instantiate(wasmModule, imports).then((inst) => done(inst, wasmModule));
      return {};
    },
  });
  if (withSysroot) mountSysroot(instance.FS);
  instance.FS.mkdirTree("/w");
  for (const [p, data] of Object.entries(inputs)) instance.FS.writeFile(p, data);
  let code = 0;
  try {
    // callMain mutates its argument array (it prepends the program name), so pass a copy.
    code = instance.callMain([...args]) ?? 0;
  } catch (e) {
    const status = (e as { status?: unknown })?.status;
    if (typeof status === "number") code = status;
    else throw e;
  }
  return {
    code,
    stderr,
    read: (p) => (instance.FS.analyzePath(p).exists ? instance.FS.readFile(p) : null),
  };
}

async function compile(req: CompileRequest): Promise<WorkerMessage> {
  const t0 = performance.now();
  const name = sanitizeSketchName(req.filename);
  const isIno = name.toLowerCase().endsWith(".ino");
  const cpp = isIno ? inoToCpp(name, req.source) : `#line 1 "${name}"\n${req.source}`;
  const libraries = detectLibraries(req.source);
  const base = { id: req.id, type: "result" as const, libraries, programBytes: null, ramBytes: null };
  const done = (m: Omit<Extract<WorkerMessage, { type: "result" }>, "durationMs">) => ({
    ...m,
    durationMs: Math.round(performance.now() - t0),
  });

  ctx.postMessage({ id: req.id, type: "progress", stage: "download" } satisfies WorkerMessage);
  await ensureToolchain();

  ctx.postMessage({ id: req.id, type: "progress", stage: "compile" } satisfies WorkerMessage);
  const c = await runTool("cc1plus", cc1plusArgs(libraries), { "/w/sketch.cpp": cpp }, true);
  const asm = c.read("/w/sketch.s");
  if (c.code !== 0 || !asm) return done({ ...base, success: false, stage: "compile", stderr: c.stderr });

  ctx.postMessage({ id: req.id, type: "progress", stage: "assemble" } satisfies WorkerMessage);
  const a = await runTool("as", AS_ARGS, { "/w/sketch.s": asm }, false);
  const obj = a.read("/w/sketch.o");
  if (a.code !== 0 || !obj) return done({ ...base, success: false, stage: "assemble", stderr: c.stderr + a.stderr });

  ctx.postMessage({ id: req.id, type: "progress", stage: "link" } satisfies WorkerMessage);
  const l = await runTool("ld", ldArgs(libraries), { "/w/sketch.o": obj }, true);
  const elf = l.read("/w/sketch.elf");
  if (l.code !== 0 || !elf) return done({ ...base, success: false, stage: "link", stderr: c.stderr + l.stderr });

  ctx.postMessage({ id: req.id, type: "progress", stage: "hex" } satisfies WorkerMessage);
  const o = await runTool("objcopy", OBJCOPY_ARGS, { "/w/sketch.elf": elf }, false);
  const hex = o.read("/w/sketch.hex");
  const sizes = elfSizes(elf);
  return done({
    ...base,
    success: o.code === 0 && !!hex,
    stage: "hex",
    stderr: c.stderr + o.stderr,
    programBytes: sizes.programBytes,
    ramBytes: sizes.ramBytes,
  });
}

ctx.onmessage = (event: MessageEvent<CompileRequest>) => {
  const req = event.data;
  compile(req)
    .then((msg) => ctx.postMessage(msg))
    .catch((err: unknown) =>
      ctx.postMessage({ id: req.id, type: "fatal", message: friendlyRuntimeError(err) } satisfies WorkerMessage)
    );
};
