// This is a server component that handles 404 errors
import { FolderX, Home } from "lucide-react";
import Link from "next/link";

// Force this page to be dynamically rendered (never prerendered)
// This is required for error pages in App Router
export const dynamic = "force-dynamic";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
      <div className="flex flex-col items-center gap-6 text-center max-w-md">
        <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <FolderX className="h-8 w-8" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-foreground">
            Page not found
          </h1>
          <p className="text-muted-foreground max-w-xs">
            The page you are looking for does not exist or has been moved.
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-xl text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-purple)]/50 focus-visible:ring-offset-2 hover:bg-accent/50 hover:text-accent-foreground bg-secondary text-secondary-foreground shadow-sm px-4 py-2 disabled:pointer-events-none focus:outline-none"
        >
          <Home className="h-4 w-4 mr-1.5" />
          <span>Return Home</span>
        </Link>
      </div>
    </div>
  );
}