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
  applicationName: "EmbedIQ",
  title: "EmbedIQ | AI-Powered Embedded Development & Debugging",
  description:
    "AI-Powered Embedded Development & Debugging. Intelligence Behind Every Circuit. Analyze C/C++ firmware, compiler output, and serial logs with evidence-aware fixes.",
  keywords: [
    "EmbedIQ",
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
    title: "EmbedIQ",
    siteName: "EmbedIQ",
    description:
      "Intelligence Behind Every Circuit. AI-powered embedded development and debugging with evidence-aware firmware analysis.",
    type: "website",
  },
  icons: {
    icon: [
      {
        url: "/brand/embediq-icon.png",
        type: "image/png",
        sizes: "256x256",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/brand/embediq-icon-dark.png",
        type: "image/png",
        sizes: "256x256",
        media: "(prefers-color-scheme: dark)",
      },
    ],
    apple: {
      url: "/brand/embediq-icon.png",
      type: "image/png",
      sizes: "256x256",
    },
  },
};

import { ClerkProvider } from "@clerk/nextjs";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/ui/theme-provider";
import { WelcomeGate } from "@/components/brand/WelcomeGate";
import { ThemeFavicon } from "@/components/brand/ThemeFavicon";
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
    <ClerkProvider
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      localization={{
        signIn: {
          start: {
            title: "Sign in to EmbedIQ",
            subtitle: "Welcome back! Please sign in to continue.",
          },
        },
        signUp: {
          start: {
            title: "Create your EmbedIQ account",
            subtitle: "Get started with EmbedIQ.",
          },
        },
      }}
    >
      <html lang="en" suppressHydrationWarning>
        <body
          className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} font-sans min-h-screen bg-background text-foreground antialiased`}
        >
          <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
            <script dangerouslySetInnerHTML={{ __html: welcomeBootScript }} />
            <WelcomeGate />
            <ThemeFavicon />
            <TooltipProvider delayDuration={200}>
              <div className="flex min-h-screen flex-col">{children}</div>
            </TooltipProvider>
          </ThemeProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}
