#!/usr/bin/env node
// Downloads the pinned avr-gcc WebAssembly toolchain (startabit/avr-gcc-wasm release v1) into
// public/toolchains/avr-gcc-wasm/v1/ and verifies every file against pinned SHA-256 sums.
// The compiler runs only in the user's browser (Web Worker); nothing here runs on a server.
// A checksum mismatch fails the build. A network failure leaves browser Verify reporting the
// toolchain as unavailable rather than shipping unverified files.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RELEASE = "https://github.com/startabit/avr-gcc-wasm/releases/download/v1";
export const FILES = {
  "COPYING": "3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986",
  "README.md": "131ddb91e3efb4eaeff491f94a810fd562f35b69ad8ce9948e363096cffdf3d9",
  "as.mjs": "61bbed90ca23c1eb091674a14853e0cef8d2ed6bbfa1b259390210514b603abc",
  "as.wasm.gz": "8fd59073e4e861bca4016412a944dd6049c957b91deb2cea652b578d45f0242d",
  "cc1plus.mjs": "1d0d11037c051f8af31b0cc20d595be9bb7caf23e7d1d567c60e0e5f7f0ee8b6",
  "cc1plus.wasm.gz": "7e36e95f26f3934a4dc86b9d984de1e5e89df80f794347d176d6dff646eb554f",
  "ld.mjs": "52924d1c389bffb3301288e191e65289c002a9c2ef5401e2472c536d077766a7",
  "ld.wasm.gz": "6ae23384697ce27858d71f8f3eccab6607ff08b5e688f90e81e918a44747ff9b",
  "manifest.json": "f81ca6a24609fb96386cf58b9aac1d00393a36526ff5200f6710b8c02d95c69e",
  "objcopy.mjs": "8d6bf1179c349a21845201c3750c5d6bae4847293b97b8a4d8894da7d5a1516d",
  "objcopy.wasm.gz": "e9b8a977a9f297225c6b512da1b63d29150dc0593d4cf185fe3576e115fe1083",
  "sysroot.tar.gz": "51c5d54ee437f1c0a78032c4f122cae0184a9ebf478312e46f175b2769192c22",
};

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, "../public/toolchains/avr-gcc-wasm/v1");
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function main() {
  mkdirSync(outDir, { recursive: true });
  const localSource = process.env.AVR_GCC_WASM_DIR; // optional offline mirror of the release
  let missing = 0;
  for (const [name, expected] of Object.entries(FILES)) {
    const target = path.join(outDir, name);
    if (existsSync(target) && sha256(readFileSync(target)) === expected) continue;
    let data;
    try {
      if (localSource) {
        data = readFileSync(path.join(localSource, name));
      } else {
        const res = await fetch(`${RELEASE}/${name}`, { redirect: "follow" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = Buffer.from(await res.arrayBuffer());
      }
    } catch (err) {
      console.warn(`[avr-toolchain] could not download ${name}: ${err.message}`);
      missing += 1;
      continue;
    }
    const actual = sha256(data);
    if (actual !== expected) {
      console.error(`[avr-toolchain] checksum mismatch for ${name}: ${actual}`);
      process.exit(1);
    }
    writeFileSync(target, data);
  }
  if (missing > 0) {
    console.warn(`[avr-toolchain] ${missing} file(s) missing; browser Uno Verify will report unavailable.`);
  } else {
    console.log(`[avr-toolchain] verified ${Object.keys(FILES).length} files in ${outDir}`);
  }
}

await main();
