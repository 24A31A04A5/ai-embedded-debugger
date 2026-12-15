"use client";

import React, { useEffect, useRef, useState } from "react";
import MonacoEditor, { type BeforeMount, type OnMount } from "@monaco-editor/react";
import { useTheme } from "next-themes";
import { useAuth } from "@clerk/nextjs";

interface CodeEditorProps {
  value: string;
  onChange: (val: string) => void;
  language?: string;
  placeholder?: string;
  readOnly?: boolean;
}

// Map editor languages to Monaco languages
const LANGUAGE_MAP: Record<string, string> = {
  c: "c",
  cpp: "cpp",
  cc: "cpp",
  h: "cpp",
  hpp: "cpp",
  ino: "cpp",
  bash: "bash",
  sh: "bash",
  json: "json",
  javascript: "javascript",
  typescript: "typescript",
  python: "python",
  rust: "rust",
  go: "go",
  java: "java",
  markdown: "markdown",
  text: "plaintext",
  plaintext: "plaintext",
};

// Monaco editor options optimized for embedded debugging
const MONACO_OPTIONS = {
  fontSize: 13,
  lineHeight: 24,
  letterSpacing: 0,
  tabSize: 2,
  insertSpaces: true,
  wordWrap: "on" as const,
  minimap: {
    enabled: false,
  },
  scrollBeyondLastLine: false,
  folding: true,
  foldingStrategy: "auto" as const,
  lineNumbers: "on" as const,
  lineNumbersMinChars: 3,
  cursorBlinking: "smooth" as const,
  cursorStyle: "line" as const,
  smoothScrolling: true,
  mouseWheelZoom: false,
  automaticLayout: true,
  overviewRulerBorder: false,
  hideCursorInOverviewRuler: true,
  padding: {
    top: 10,
    bottom: 10,
  },
  scrollbar: {
    verticalScrollbarSize: 8,
    horizontalScrollbarSize: 8,
    useShadows: false,
  },
  quickSuggestions: {
    other: true,
    comments: false,
    strings: false,
  },
  suggest: {
    showKeywords: false,
    showSnippets: false,
  },
  accessibilitySupport: "on" as const,
  selectionHighlight: true,
  renderLineHighlight: "line" as const,
  codeLenses: false,
};

let themesRegistered = false;

/**
 * Monaco is loaded through an AMD loader that defines a global `define` with `define.amd`.
 * Clerk's browser bundle is UMD: if it executes after that loader, it registers itself as an
 * AMD module instead of setting `window.Clerk`, so Clerk never loads. On a direct refresh of
 * /workspace that left the user without a session (no avatar, no projects, no files). Mount
 * Monaco only after Clerk has loaded; the fallback timeout keeps the editor usable if Clerk
 * itself cannot load.
 */
const CLERK_WAIT_FALLBACK_MS = 15000;

const registerEmbedIQThemes: BeforeMount = (monaco) => {
  if (themesRegistered) return;
  themesRegistered = true;

  monaco.editor.defineTheme("embediq-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "737373", fontStyle: "italic" },
      { token: "keyword", foreground: "171717", fontStyle: "bold" },
      { token: "type", foreground: "404040" },
      { token: "string", foreground: "525252" },
      { token: "number", foreground: "262626" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#171717",
      "editorLineNumber.foreground": "#a3a3a3",
      "editorLineNumber.activeForeground": "#171717",
      "editor.lineHighlightBackground": "#f5f5f5",
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": "#e5e5e5",
      "editorCursor.foreground": "#171717",
      "editorGutter.background": "#ffffff",
      "editorIndentGuide.background1": "#e5e5e5",
      "editorIndentGuide.activeBackground1": "#a3a3a3",
    },
  });

  monaco.editor.defineTheme("embediq-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "737373", fontStyle: "italic" },
      { token: "keyword", foreground: "f5f5f5", fontStyle: "bold" },
      { token: "type", foreground: "d4d4d4" },
      { token: "string", foreground: "a3a3a3" },
      { token: "number", foreground: "e5e5e5" },
    ],
    colors: {
      "editor.background": "#141414",
      "editor.foreground": "#ededed",
      "editorLineNumber.foreground": "#525252",
      "editorLineNumber.activeForeground": "#e5e5e5",
      "editor.lineHighlightBackground": "#1c1c1c",
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": "#333333",
      "editorCursor.foreground": "#f5f5f5",
      "editorGutter.background": "#141414",
      "editorIndentGuide.background1": "#262626",
      "editorIndentGuide.activeBackground1": "#525252",
    },
  });
};

export function CodeEditor({
  value,
  onChange,
  language = "c",
  placeholder = "",
  readOnly = false,
}: CodeEditorProps) {
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const [mounted, setMounted] = useState(false);
  const { resolvedTheme } = useTheme();
  const { isLoaded: clerkLoaded } = useAuth();
  const [clerkWaitExpired, setClerkWaitExpired] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (clerkLoaded) return;
    const timer = setTimeout(() => setClerkWaitExpired(true), CLERK_WAIT_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [clerkLoaded]);

  const handleEditorDidMount: OnMount = (editor) => {
    editorRef.current = editor;
  };

  const handleEditorChange = (newValue: string | undefined) => {
    if (readOnly) return;
    if (newValue !== undefined) {
      onChange(newValue);
    }
  };

  const fontFamily =
    "var(--font-geist-mono), 'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace";
  const monacoTheme = resolvedTheme === "dark" ? "embediq-dark" : "embediq-light";

  if (!mounted || (!clerkLoaded && !clerkWaitExpired)) {
    return (
      <div className="relative flex-1 w-full min-h-0 overflow-hidden bg-background font-mono text-[13px] leading-6">
        <div className="absolute inset-0 flex min-h-0 overflow-hidden">
          <div
            aria-hidden="true"
            className="h-full shrink-0 overflow-hidden border-r border-border/60 bg-muted/40 px-3 py-4 text-right text-[11px] leading-6 tracking-tight text-muted-foreground/45 select-none"
            style={{ fontFamily: "var(--font-geist-mono)" }}
          />
          <div className="relative min-w-0 flex-1 overflow-hidden p-3">
            <pre
              className="w-full h-full resize-none bg-transparent font-mono text-[13px] leading-6 tracking-normal tab-size-2 outline-none whitespace-pre-wrap"
              style={{
                fontFamily: "var(--font-geist-mono)",
                fontSize: "13px",
                lineHeight: "24px",
                letterSpacing: "normal",
                color: "var(--foreground)",
              }}
            >
              {value || placeholder || "Code preview will appear here after hydration..."}
            </pre>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 w-full min-h-0 overflow-hidden bg-background font-mono text-[13px] leading-6">
      {!value && placeholder && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-14 right-4 top-2.5 z-10 select-none font-mono text-[12px] leading-6 text-muted-foreground/55 whitespace-pre-wrap"
          style={{ fontFamily }}
        >
          {placeholder}
        </div>
      )}
      <MonacoEditor
        height="100%"
        width="100%"
        theme={monacoTheme}
        value={value ?? ""}
        language={LANGUAGE_MAP[language.toLowerCase()] || "plaintext"}
        beforeMount={registerEmbedIQThemes}
        onMount={handleEditorDidMount}
        onChange={handleEditorChange}
        options={{
          ...MONACO_OPTIONS,
          fontFamily,
          readOnly,
          domReadOnly: readOnly,
        }}
      />
    </div>
  );
}
