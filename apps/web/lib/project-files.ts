const CODE_EXTENSIONS = new Set([
  ".c",
  ".cpp",
  ".h",
  ".hpp",
  ".cc",
  ".cxx",
  ".ino",
  ".py",
]);

const LOG_EXTENSIONS = new Set([".log", ".txt"]);

export const PROJECT_FILE_ACCEPT = [
  ...CODE_EXTENSIONS,
  ...LOG_EXTENSIONS,
].join(",");

export type ProjectFileType = "code" | "log";

export function getProjectFileType(filename: string): ProjectFileType | null {
  const extension = filename.slice(filename.lastIndexOf(".")).toLowerCase();
  if (CODE_EXTENSIONS.has(extension)) return "code";
  if (LOG_EXTENSIONS.has(extension)) return "log";
  return null;
}
