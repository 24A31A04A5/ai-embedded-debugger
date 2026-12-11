export function downloadTextFile(filename: string, content: string): void {
  const safeName = filename.trim() || "untitled.c";
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

interface SavePickerHandle {
  createWritable: () => Promise<{
    write: (data: string) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

type WindowWithSavePicker = Window & {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<SavePickerHandle>;
};

export async function saveToComputerWithPicker(
  filename: string,
  content: string
): Promise<{ status: "saved" | "downloaded" | "cancelled"; filename: string }> {
  const safeName = filename.trim() || "untitled.c";
  const pickerWin = typeof window !== "undefined" ? (window as WindowWithSavePicker) : null;

  if (pickerWin && typeof pickerWin.showSaveFilePicker === "function") {
    try {
      const handle = await pickerWin.showSaveFilePicker({
        suggestedName: safeName,
        types: [
          {
            description: "Embedded source or log file",
            accept: {
              "text/plain": [".ino", ".c", ".h", ".cpp", ".hpp", ".cc", ".cxx", ".py", ".log", ".txt"],
            },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      return { status: "saved", filename: safeName };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return { status: "cancelled", filename: safeName };
      }
      if (error instanceof Error && error.name === "AbortError") {
        return { status: "cancelled", filename: safeName };
      }
      throw error;
    }
  }

  downloadTextFile(safeName, content);
  return { status: "downloaded", filename: safeName };
}
