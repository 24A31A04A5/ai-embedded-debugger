"use client";

import { AlertCircle, Home, RefreshCw } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

// Error components in App Router must be client components when they have interactive elements
export const dynamic = "force-dynamic";
export const revalidate = 0;

interface ErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function Error({ error, reset }: ErrorProps) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
      <div className="flex flex-col items-center gap-6 text-center max-w-md">
        <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <AlertCircle className="h-8 w-8" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-foreground">
            Something went wrong
          </h1>
          <p className="text-muted-foreground max-w-xs">
            {error.message || "An unexpected error occurred. Please try again."}
          </p>
        </div>

        <div className="flex gap-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-xl text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-purple)]/50 focus-visible:ring-offset-2 hover:bg-accent/50 hover:text-accent-foreground bg-secondary text-secondary-foreground shadow-sm px-4 py-2 disabled:pointer-events-none focus:outline-none"
          >
            <Home className="h-4 w-4 mr-1.5" />
            <span>Go Home</span>
          </Link>

          <Button size="sm" onClick={reset}>
            <RefreshCw className="h-4 w-4" />
            <span>Try Again</span>
          </Button>
        </div>
      </div>
    </div>
  );
}