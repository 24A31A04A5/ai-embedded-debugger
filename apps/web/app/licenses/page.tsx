import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Open-source licences · EmbedIQ",
  description: "Licences and source code for the open-source compiler EmbedIQ runs in your browser.",
};

const RELEASE = "https://github.com/startabit/avr-gcc-wasm/releases/tag/v1";
const REPO = "https://github.com/startabit/avr-gcc-wasm";
const TOOLCHAIN = "/toolchains/avr-gcc-wasm/v1";

const COMPONENTS: Array<{ name: string; licence: string }> = [
  { name: "GNU GCC 7.3.0 (cc1plus) with Arduino's AVR patches", licence: "GNU GPL 3.0" },
  { name: "GNU binutils 2.42 (as, ld, objcopy)", licence: "GNU GPL 3.0" },
  { name: "GMP, MPFR and MPC (inside cc1plus)", licence: "GNU LGPL 3.0" },
  { name: "libgcc", licence: "GNU GPL 3.0 with the GCC Runtime Library Exception" },
  { name: "AVR-LibC", licence: "Modified BSD" },
  { name: "Arduino AVR core 1.8.8, Wire, SPI, SoftwareSerial, EEPROM, Servo 1.3.0", licence: "GNU LGPL 2.1" },
  { name: "Adafruit NeoPixel 1.15.5", licence: "GNU LGPL 3.0" },
  { name: "HCSR04 2.0.0", licence: "MIT" },
];

export default function LicensesPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 text-sm leading-6 text-foreground">
      <h1 className="text-2xl font-semibold">Open-source licences</h1>
      <section id="avr-gcc-wasm" className="mt-8 space-y-4">
        <h2 className="text-lg font-semibold">Arduino Uno compiler (runs in your browser)</h2>
        <p>
          Verify for Arduino Uno / Nano compiles your sketch on your own device with the Arduino IDE&apos;s
          avr-gcc toolchain built as WebAssembly by the{" "}
          <a className="underline" href={REPO} target="_blank" rel="noopener noreferrer">
            avr-gcc-wasm
          </a>{" "}
          project (release v1). EmbedIQ distributes these files unmodified; your code is not sent to a
          server to be compiled. Programs you compile are not covered by the GPL (GCC Runtime Library
          Exception).
        </p>
        <ul className="list-disc space-y-1 pl-5">
          {COMPONENTS.map((c) => (
            <li key={c.name}>
              {c.name}: {c.licence}
            </li>
          ))}
        </ul>
        <p>
          Complete corresponding source code for every component, with the build scripts, is published
          with the same release:{" "}
          <a className="underline" href={RELEASE} target="_blank" rel="noopener noreferrer">
            {RELEASE}
          </a>
          . The full GPL text and the upstream notice are served alongside the binaries:{" "}
          <a className="underline" href={`${TOOLCHAIN}/COPYING`}>
            COPYING
          </a>{" "}
          and{" "}
          <a className="underline" href={`${TOOLCHAIN}/README.md`}>
            README
          </a>
          .
        </p>
      </section>
      <p className="mt-10">
        <Link className="underline" href="/">
          Back to EmbedIQ
        </Link>
      </p>
    </main>
  );
}
