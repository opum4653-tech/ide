/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import type * as Monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import cssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker";
import htmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

export interface MonacoCodePreviewProps {
  value: string;
  language: string;
  filename?: string;
  className?: string;
  readOnly?: boolean;
  initialLine?: number;
  onChange?: (value: string) => void;
  onSave?: () => void;
  onSelectionAskAi?: (selectionText: string, startLine: number, endLine: number) => void;
  onCursorChange?: (info: { cursorLine: number; selectionPreview?: string }) => void;
  onInlinePrompt?: (promptText: string, selectionText: string, startLine: number, endLine: number) => void;
}

function configureMonacoWorkers(): void {
  const monacoWindow = window as unknown as {
    MonacoEnvironment?: {
      getWorker(moduleId: string, label: string): Worker;
    };
  };
  monacoWindow.MonacoEnvironment = {
    getWorker(_moduleId, label) {
      if (label === "json") return new jsonWorker();
      if (label === "css" || label === "scss" || label === "less") return new cssWorker();
      if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker();
      if (label === "typescript" || label === "javascript") return new tsWorker();
      return new editorWorker();
    },
  };
}

export function MonacoCodePreview({
  value,
  language,
  filename,
  className,
  readOnly = true,
  initialLine,
  onChange,
  onSave,
  onSelectionAskAi,
  onCursorChange,
  onInlinePrompt,
}: MonacoCodePreviewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onAskAiRef = useRef(onSelectionAskAi);
  const onCursorRef = useRef(onCursorChange);
  const onInlineRef = useRef(onInlinePrompt);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  onAskAiRef.current = onSelectionAskAi;
  onCursorRef.current = onCursorChange;
  onInlineRef.current = onInlinePrompt;
  const [failed, setFailed] = useState(false);
  const [inlinePrompt, setInlinePrompt] = useState<{
    selectionText: string;
    startLine: number;
    endLine: number;
  } | null>(null);
  const [inlineInput, setInlineInput] = useState("");

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;

    configureMonacoWorkers();

    void import("monaco-editor").then((monaco) => {
      if (disposed || !hostRef.current) return;

      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      const editor = monaco.editor.create(host, {
        value,
        language,
        readOnly,
        automaticLayout: false,
        domReadOnly: readOnly,
        contextmenu: true,
        folding: true,
        lineNumbers: "on",
        minimap: { enabled: false },
        renderLineHighlight: readOnly ? "none" : "line",
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        wordWrap: "on",
        fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
        fontSize: 12,
        padding: { top: 12, bottom: 12 },
        ariaLabel: filename ? `Code editor: ${filename}` : "Code preview",
        theme: isDark ? "vs-dark" : "vs",
      });
      editorRef.current = editor;

      if (initialLine && initialLine > 0) {
        editor.revealLineInCenter(initialLine);
        editor.setPosition({ lineNumber: initialLine, column: 1 });
      }

      editor.onDidChangeModelContent(() => {
        if (!readOnly) {
          onChangeRef.current?.(editor.getValue());
        }
      });

      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        onSaveRef.current?.();
      });

      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK, () => {
        const sel = editor.getSelection();
        const model = editor.getModel();
        if (!sel || !model) return;
        const picked = model.getValueInRange(sel).trim() || model.getLineContent(sel.startLineNumber).trim();
        setInlineInput("");
        setInlinePrompt({
          selectionText: picked.slice(0, 600),
          startLine: sel.startLineNumber,
          endLine: sel.endLineNumber,
        });
      });

      let cursorTimer: ReturnType<typeof setTimeout> | undefined;
      editor.onDidChangeCursorSelection(() => {
        if (!onCursorRef.current) return;
        if (cursorTimer) clearTimeout(cursorTimer);
        cursorTimer = setTimeout(() => {
          const sel = editor.getSelection();
          const model = editor.getModel();
          if (!sel || !model) return;
          const preview = model.getValueInRange(sel).trim().slice(0, 240) || undefined;
          onCursorRef.current?.({
            cursorLine: sel.positionLineNumber,
            selectionPreview: preview,
          });
        }, 120);
      });

      if (onAskAiRef.current) {
        editor.addAction({
          id: "ninide.askAiSelection",
          label: "Ask NinIDE AI about selection",
          contextMenuGroupId: "navigation",
          run: (ed) => {
            const sel = ed.getSelection();
            const model = ed.getModel();
            if (!sel || !model) return;
            const picked = model.getValueInRange(sel).trim() || model.getLineContent(sel.startLineNumber);
            onAskAiRef.current?.(picked, sel.startLineNumber, sel.endLineNumber);
          },
        });
      }

      resizeObserver = new ResizeObserver(() => editor.layout());
      resizeObserver.observe(host);

      themeObserver = new MutationObserver(() => {
        const dark = document.documentElement.getAttribute("data-theme") === "dark";
        monaco.editor.setTheme(dark ? "vs-dark" : "vs");
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
    }).catch((err) => {
      console.error("[MonacoCodePreview] mount failed:", err);
      if (!disposed) setFailed(true);
    });

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      editorRef.current?.dispose();
      editorRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filename, language, readOnly]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (editor.getValue() !== value) {
      editor.setValue(value);
    }
  }, [value]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !initialLine || initialLine <= 0) return;
    editor.revealLineInCenter(initialLine);
    editor.setPosition({ lineNumber: initialLine, column: 1 });
  }, [initialLine]);

  const submitInline = () => {
    if (!inlinePrompt || !inlineInput.trim()) return;
    const text = inlineInput.trim();
    if (onInlineRef.current) {
      onInlineRef.current(text, inlinePrompt.selectionText, inlinePrompt.startLine, inlinePrompt.endLine);
    } else {
      window.dispatchEvent(
        new CustomEvent("ninide:inline-prompt", {
          detail: {
            filename,
            promptText: text,
            selectionText: inlinePrompt.selectionText,
            startLine: inlinePrompt.startLine,
            endLine: inlinePrompt.endLine,
          },
        }),
      );
    }
    setInlinePrompt(null);
    setInlineInput("");
  };

  if (failed) {
    return (
      <pre className={className}>
        <code>{value}</code>
      </pre>
    );
  }

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      {inlinePrompt && (
        <div
          role="dialog"
          aria-label="Inline AI edit prompt"
          style={{
            position: "absolute",
            top: 8,
            left: 12,
            right: 12,
            zIndex: 20,
            display: "flex",
            gap: 6,
            alignItems: "center",
            padding: "6px 8px",
            borderRadius: "var(--wb-radius-md)",
            border: "1px solid var(--wb-border-default)",
            background: "var(--wb-card-bg)",
            boxShadow: "var(--wb-shadow-md)",
          }}
        >
          <input
            type="text"
            autoFocus
            value={inlineInput}
            placeholder={`Edit L${inlinePrompt.startLine}–L${inlinePrompt.endLine} (Ctrl+K)…`}
            onChange={(e) => setInlineInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitInline();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setInlinePrompt(null);
              }
            }}
            style={{
              flex: 1,
              minWidth: 0,
              border: "none",
              outline: "none",
              background: "transparent",
              color: "var(--wb-text-strong)",
              fontSize: "var(--wb-font-size-sm)",
            }}
          />
          <button
            type="button"
            onClick={submitInline}
            style={{
              padding: "3px 8px",
              borderRadius: "var(--wb-radius-sm)",
              border: "1px solid var(--wb-border-default)",
              background: "var(--wb-bg-tertiary)",
              color: "var(--wb-text-strong)",
              fontSize: "var(--wb-font-size-xs)",
              cursor: "pointer",
            }}
          >
            Ask AI
          </button>
          <button
            type="button"
            onClick={() => setInlinePrompt(null)}
            aria-label="Close inline AI prompt"
            style={{
              padding: "3px 6px",
              borderRadius: "var(--wb-radius-sm)",
              border: "none",
              background: "transparent",
              color: "var(--wb-text-light)",
              fontSize: "var(--wb-font-size-xs)",
              cursor: "pointer",
            }}
          >
            ×
          </button>
        </div>
      )}
      <div ref={hostRef} className={className} data-testid="monaco-code-preview" style={{ height: "100%" }} />
    </div>
  );
}
