"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface DeleteProjectDialogProps {
  open: boolean;
  project: { id: string; name: string } | null;
  onOpenChange: (open: boolean) => void;
  onConfirmDelete: (projectId: string) => Promise<void>;
}

export function DeleteProjectDialog({
  open,
  project,
  onOpenChange,
  onConfirmDelete,
}: DeleteProjectDialogProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setError(null);
    }
  }, [open]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && deleting) return;
    onOpenChange(nextOpen);
  };

  const handleConfirm = async () => {
    if (!project || deleting) return;
    setError(null);
    setDeleting(true);
    try {
      await onConfirmDelete(project.id);
      onOpenChange(false);
    } catch (cause) {
      console.error("Failed to delete project", cause);
      setError(
        cause instanceof Error ? cause.message : "Could not delete the project."
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete Project</DialogTitle>
          <DialogDescription>
            Are you sure you want to delete{" "}
            <span className="font-semibold text-foreground">
              {project?.name ?? "this project"}
            </span>
            ?
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">This action cannot be undone.</p>
          <p>
            Deleting{" "}
            <span className="font-mono text-foreground">{project?.name}</span>{" "}
            will permanently remove its uploaded firmware files, logs, debugging sessions, AI diagnoses, and attached datasheets stored in EmbedIQ. Your other projects remain untouched.
          </p>
        </div>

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
            disabled={deleting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleConfirm}
            disabled={!project || deleting}
          >
            {deleting ? "Deleting..." : "Delete Project"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
