import * as React from "react";
import Link from "next/link";
import { Cpu, FileTerminal, Sparkles } from "lucide-react";

import { BrandLogo } from "@/components/brand/BrandLogo";

const HIGHLIGHTS = [
  { icon: FileTerminal, title: "Compiler & linker errors", body: "Trace GCC / Clang diagnostics back to the line that caused them." },
  { icon: Cpu, title: "Serial & UART logs", body: "Spot resets, panics and watchdog loops in device output." },
  { icon: Sparkles, title: "Evidence-aware fixes", body: "Root cause, confidence and a proposed patch you can review." },
];

/** Monochrome frame around Clerk's sign-in / sign-up cards. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative isolate flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center px-4 pt-4 sm:px-6 sm:pt-6">
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2.5 rounded-full text-sm font-semibold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLogo
            priority
            sizes="36px"
            className="h-9 w-9 shrink-0 object-contain"
          />
          <span>EmbedIQ</span>
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <div className="grid w-full max-w-5xl grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-14">
          <section className="hidden lg:block" aria-label="About">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">Firmware debugging, grounded</p>
            <h1 className="mt-3 max-w-md text-4xl font-semibold leading-tight tracking-tight text-foreground">
              Find the root cause, not just the error.
            </h1>
            <ul className="mt-8 max-w-md space-y-3">
              {HIGHLIGHTS.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex items-start gap-3.5 rounded-xl border border-border bg-card/80 p-4">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-foreground">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <div className="flex min-w-0 justify-center">{children}</div>
        </div>
      </main>
    </div>
  );
}
