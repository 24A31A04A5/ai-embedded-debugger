import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "AI Embedded Debugger — AI-Powered Debugging for Embedded Developers",
  description:
    "Debug C/C++ firmware faster with AI-powered compiler error analysis, serial log diagnosis, and evidence-aware fixes. Built for embedded developers and students.",
  keywords: [
    "embedded debugging",
    "firmware debugger",
    "C/C++ debugging",
    "compiler error analysis",
    "serial log analysis",
    "AI debugging",
    "embedded development",
    "IoT debugging",
    "ESP32",
    "Arduino",
    "STM32",
  ],
  openGraph: {
    title: "AI Embedded Debugger",
    description:
      "AI-powered debugging for embedded developers. Analyze compiler errors, serial logs, and get evidence-aware diagnosis.",
    type: "website",
  },
};

import { ClerkProvider } from "@clerk/nextjs";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/ui/theme-provider";
import { WelcomeGate } from "@/components/brand/WelcomeGate";
import { welcomeBootScript } from "@/components/brand/welcome-boot";

// Force dynamic rendering - this layout wraps client components with providers
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider>
      <html lang="en" suppressHydrationWarning>
        <body
          className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} font-sans min-h-screen bg-background text-foreground antialiased`}
        >
          <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
            <script dangerouslySetInnerHTML={{ __html: welcomeBootScript }} />
            <WelcomeGate />
            <TooltipProvider delayDuration={200}>
              <div className="flex min-h-screen flex-col">{children}</div>
            </TooltipProvider>
          </ThemeProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}
