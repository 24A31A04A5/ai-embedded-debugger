"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface UnsavedChangesDialogProps {
  open: boolean;
  filename?: string;
  projectName?: string;
  targetDescription?: string;
  isSaving?: boolean;
  onSaveAndContinue: () => Promise<void> | void;
  onDiscardAndContinue: () => void;
  onCancel: () => void;
}

export function UnsavedChangesDialog({
  open,
  filename,
  projectName,
  targetDescription = "switch projects",
  isSaving = false,
  onSaveAndContinue,
  onDiscardAndContinue,
  onCancel,
}: UnsavedChangesDialogProps) {
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !isSaving) {
      onCancel();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Unsaved Changes</DialogTitle>
          <DialogDescription>
            {filename ? (
              <>
                <span className="font-mono text-foreground">{filename}</span> in{" "}
                <span className="font-medium text-foreground">
                  {projectName || "current project"}
                </span>{" "}
                has unsaved edits. Save your changes before you {targetDescription}?
              </>
            ) : (
              `Save your unsaved edits in ${projectName || "the current project"} before you ${targetDescription}?`
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSaving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={onDiscardAndContinue}
            disabled={isSaving}
          >
            Discard
          </Button>
          <Button
            type="button"
            onClick={() => void onSaveAndContinue()}
            disabled={isSaving}
          >
            {isSaving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
