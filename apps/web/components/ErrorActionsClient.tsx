"use client";

import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";

interface ErrorActionsClientProps {
  reset: () => void;
}

export function ErrorActionsClient({ reset }: ErrorActionsClientProps) {
  return (
    <Button size="sm" onClick={reset}>
      <RefreshCw className="h-4 w-4" />
      <span>Try Again</span>
    </Button>
  );
}