"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getProjectFileType } from "@/lib/project-files";

export type SaveDialogMode = "save-as" | "name-new";
export type SaveAsDestination = "project" | "computer";

interface SaveAsDialogProps {
  open: boolean;
  mode: SaveDialogMode;
  initialFilename: string;
  projectName?: string;
  existingProjectFilenames: string[];
  onOpenChange: (open: boolean) => void;
  onConfirmProjectSave: (filename: string) => Promise<void>;
  onConfirmComputerSave: (filename: string) => Promise<void>;
}

export function SaveAsDialog({
  open,
  mode,
  initialFilename,
  projectName,
  existingProjectFilenames,
  onOpenChange,
  onConfirmProjectSave,
  onConfirmComputerSave,
}: SaveAsDialogProps) {
  const [filename, setFilename] = useState(initialFilename);
  const [destination, setDestination] = useState<SaveAsDestination>("project");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFilename(initialFilename);
      setDestination("project");
      setError(null);
    }
  }, [open, initialFilename]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && submitting) return;
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const trimmed = filename.trim();
    if (!trimmed) {
      setError("Enter a filename.");
      return;
    }

    if (destination === "project") {
      if (!getProjectFileType(trimmed)) {
        setError(
          "Unsupported extension for EmbedIQ project storage. Use .c, .h, .cpp, .hpp, .cc, .cxx, .ino, .py, or .log."
        );
        return;
      }
      if (
        existingProjectFilenames.some(
          (existing) => existing.toLowerCase() === trimmed.toLowerCase()
        )
      ) {
        setError(
          `A file named "${trimmed}" already exists in this project. Choose a new filename so the existing file is not overwritten.`
        );
        return;
      }
    }

    setError(null);
    setSubmitting(true);
    try {
      if (destination === "project") {
        await onConfirmProjectSave(trimmed);
      } else {
        await onConfirmComputerSave(trimmed);
      }
      onOpenChange(false);
    } catch (cause) {
      console.error("Save As failed", cause);
      setError(
        cause instanceof Error ? cause.message : "Could not complete save operation."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === "name-new" ? "Name File Before Saving" : "Save As"}
          </DialogTitle>
          <DialogDescription>
            {mode === "name-new"
              ? `Enter a filename to save this buffer into ${projectName || "the active EmbedIQ project"}.`
              : "Choose a filename and destination for a new copy of the current buffer."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <label htmlFor="save-as-filename" className="text-xs font-medium text-foreground">
              Filename
            </label>
            <Input
              id="save-as-filename"
              value={filename}
              onChange={(event) => {
                setFilename(event.target.value);
                setError(null);
              }}
              placeholder="e.g., sketch_copy.ino"
              maxLength={128}
              required
              autoFocus
              disabled={submitting}
            />
          </div>

          {mode === "save-as" && (
            <fieldset className="space-y-2" disabled={submitting}>
              <legend className="text-xs font-medium text-foreground">Destination</legend>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-2.5 text-xs hover:bg-accent/40">
                <input
                  type="radio"
                  name="save-as-destination"
                  value="project"
                  checked={destination === "project"}
                  onChange={() => {
                    setDestination("project");
                    setError(null);
                  }}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-medium text-foreground">
                    Save as a new file in EmbedIQ project
                  </span>
                  <span className="text-muted-foreground">
                    Stores in {projectName || "active project"} via authenticated upload without modifying the original file.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-2.5 text-xs hover:bg-accent/40">
                <input
                  type="radio"
                  name="save-as-destination"
                  value="computer"
                  checked={destination === "computer"}
                  onChange={() => {
                    setDestination("computer");
                    setError(null);
                  }}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-medium text-foreground">Save to this computer</span>
                  <span className="text-muted-foreground">
                    Uses your browser&apos;s save picker when supported, or triggers a file download.
                  </span>
                </span>
              </label>
            </fieldset>
          )}

          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting || !filename.trim()}>
              {submitting
                ? "Saving..."
                : destination === "computer"
                  ? "Save to Computer"
                  : mode === "name-new"
                    ? "Save to Project"
                    : "Save Copy"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
