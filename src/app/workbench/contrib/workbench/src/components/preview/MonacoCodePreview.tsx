/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import debounce from "lodash/debounce";
import type * as Monaco from "monaco-editor";
import { configureMonacoWorkers } from "./monacoWorkers";
import { product } from "@app/product";

export interface MonacoCodePreviewProps {
  value: string;
  language: string;
  filename?: string;
  className?: string;
  readOnly?: boolean;
  initialLine?: number;
  initialEndLine?: number;
  selectionNonce?: number;
  addedLines?: readonly number[];
  deletedAfterLines?: readonly number[];
  onChange?: (value: string) => void;
  onSave?: () => void;
  onSelectionAskAi?: (selectionText: string, startLine: number, endLine: number) => void;
  onCursorChange?: (info: { cursorLine: number; selectionPreview?: string }) => void;
  onInlinePrompt?: (promptText: string, selectionText: string, startLine: number, endLine: number) => void;
  inlineCompletionEnabled?: boolean;
  inlineCompletionDelayMs?: number;
  onInlineCompletion?: (info: {
    filename?: string;
    language: string;
    value: string;
    cursorLine: number;
    cursorColumn: number;
    signal: AbortSignal;
  }) => Promise<string | null>;
}

function applyLineRangeSelection(
  monaco: typeof Monaco,
  editor: Monaco.editor.IStandaloneCodeEditor,
  startLine?: number,
  endLine?: number,
): void {
  if (!startLine || !Number.isFinite(startLine) || startLine < 1) return;
  const model = editor.getModel();
  if (!model) return;
  const lineCount = Math.max(1, model.getLineCount());
  const start = Math.max(1, Math.min(Math.floor(startLine), lineCount));
  if (endLine !== undefined && Number.isFinite(endLine) && endLine >= start) {
    const end = Math.max(start, Math.min(Math.floor(endLine), lineCount));
    const range = new monaco.Range(start, 1, end, model.getLineMaxColumn(end));
    editor.revealRangeInCenter(range, monaco.editor.ScrollType.Smooth);
    editor.setSelection(range);
  } else {
    editor.revealLineInCenter(start, monaco.editor.ScrollType.Smooth);
    editor.setPosition({ lineNumber: start, column: 1 });
  }
  editor.focus();
}

export function MonacoCodePreview({
  value,
  language,
  filename,
  className,
  readOnly = true,
  initialLine,
  initialEndLine,
  selectionNonce,
  addedLines,
  deletedAfterLines,
  onChange,
  onSave,
  onSelectionAskAi,
  onCursorChange,
  onInlinePrompt,
  inlineCompletionEnabled = true,
  inlineCompletionDelayMs = 120,
  onInlineCompletion,
}: MonacoCodePreviewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const initialLineRef = useRef(initialLine);
  const initialEndLineRef = useRef(initialEndLine);
  const addedLinesRef = useRef(addedLines);
  const deletedAfterLinesRef = useRef(deletedAfterLines);
  const diffDecorationsRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  initialLineRef.current = initialLine;
  initialEndLineRef.current = initialEndLine;
  addedLinesRef.current = addedLines;
  deletedAfterLinesRef.current = deletedAfterLines;
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onAskAiRef = useRef(onSelectionAskAi);
  const onCursorRef = useRef(onCursorChange);
  const onInlineRef = useRef(onInlinePrompt);
  const inlineCompletionEnabledRef = useRef(inlineCompletionEnabled);
  const inlineCompletionDelayMsRef = useRef(inlineCompletionDelayMs);
  const onInlineCompletionRef = useRef(onInlineCompletion);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  onAskAiRef.current = onSelectionAskAi;
  onCursorRef.current = onCursorChange;
  onInlineRef.current = onInlinePrompt;
  inlineCompletionEnabledRef.current = inlineCompletionEnabled;
  inlineCompletionDelayMsRef.current = inlineCompletionDelayMs;
  onInlineCompletionRef.current = onInlineCompletion;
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
    let completionDisposable: Monaco.IDisposable | null = null;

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
      monacoRef.current = monaco;
      diffDecorationsRef.current = editor.createDecorationsCollection([]);

      const applyPendingDiffDecorations = () => {
        const model = editor.getModel();
        const collection = diffDecorationsRef.current;
        if (!model || !collection) return;
        const maxLine = Math.max(1, model.getLineCount());
        const nextDecorations: Monaco.editor.IModelDeltaDecoration[] = [];
        const addedSet = new Set(addedLinesRef.current ?? []);
        for (const ln of addedSet) {
          if (!Number.isFinite(ln) || ln < 1 || ln > maxLine) continue;
          nextDecorations.push({
            range: new monaco.Range(ln, 1, ln, 1),
            options: {
              isWholeLine: true,
              className: "wb-monaco-diff-add-line",
              linesDecorationsClassName: "wb-monaco-diff-add-gutter",
              stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          });
        }
        for (const ln of deletedAfterLinesRef.current ?? []) {
          if (!Number.isFinite(ln) || ln < 1 || ln > maxLine) continue;
          if (addedSet.has(ln)) continue;
          nextDecorations.push({
            range: new monaco.Range(ln, 1, ln, 1),
            options: {
              isWholeLine: false,
              linesDecorationsClassName: "wb-monaco-diff-del-gutter",
              stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          });
        }
        collection.set(nextDecorations);
      };
      applyPendingDiffDecorations();

      applyLineRangeSelection(monaco, editor, initialLineRef.current, initialEndLineRef.current);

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

      const emitCursor = debounce(() => {
        const sel = editor.getSelection();
        const model = editor.getModel();
        if (!sel || !model) return;
        const preview = model.getValueInRange(sel).trim().slice(0, 240) || undefined;
        onCursorRef.current?.({
          cursorLine: sel.positionLineNumber,
          selectionPreview: preview,
        });
      }, 120);
      editor.onDidChangeCursorSelection(() => {
        if (!onCursorRef.current) return;
        emitCursor();
      });

      if (onAskAiRef.current) {
        editor.addAction({
          id: "app.askAiSelection",
          label: `Ask ${product.nameShort} AI about selection`,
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

      if (!readOnly && onInlineCompletionRef.current) {
        completionDisposable = monaco.languages.registerInlineCompletionsProvider(language, {
          provideInlineCompletions: async (model, position, _context, token) => {
            if (!inlineCompletionEnabledRef.current || !onInlineCompletionRef.current || token.isCancellationRequested) {
              return { items: [] };
            }
            const controller = new AbortController();
            const sub = token.onCancellationRequested(() => controller.abort());
            const delayMs = Math.max(20, Math.min(2000, Number(inlineCompletionDelayMsRef.current) || 120));
            try {
              await new Promise<void>((resolveDelay) => {
                const timer = setTimeout(resolveDelay, delayMs);
                controller.signal.addEventListener(
                  "abort",
                  () => {
                    clearTimeout(timer);
                    resolveDelay();
                  },
                  { once: true },
                );
              });
              if (!inlineCompletionEnabledRef.current || token.isCancellationRequested || controller.signal.aborted) {
                return { items: [] };
              }
              const suggestion = await onInlineCompletionRef.current({
                filename,
                language,
                value: model.getValue(),
                cursorLine: position.lineNumber,
                cursorColumn: position.column,
                signal: controller.signal,
              });
              if (!suggestion || token.isCancellationRequested) {
                return { items: [] };
              }
              return {
                items: [
                  {
                    insertText: suggestion,
                    range: new monaco.Range(
                      position.lineNumber,
                      position.column,
                      position.lineNumber,
                      position.column,
                    ),
                  },
                ],
              };
            } finally {
              sub.dispose();
            }
          },
          freeInlineCompletions: () => {},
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
      completionDisposable?.dispose();
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      diffDecorationsRef.current?.clear();
      diffDecorationsRef.current = null;
      editorRef.current?.dispose();
      editorRef.current = null;
      monacoRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filename, language, readOnly]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (editor.getValue() !== value) {
      editor.setValue(value);
    }
    if (monacoRef.current && initialLineRef.current && initialLineRef.current > 0) {
      applyLineRangeSelection(monacoRef.current, editor, initialLineRef.current, initialEndLineRef.current);
    }
  }, [value]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const collection = diffDecorationsRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !collection || !model) return;
    const maxLine = Math.max(1, model.getLineCount());
    const nextDecorations: Monaco.editor.IModelDeltaDecoration[] = [];
    const addedSet = new Set(addedLines ?? []);
    for (const ln of addedSet) {
      if (!Number.isFinite(ln) || ln < 1 || ln > maxLine) continue;
      nextDecorations.push({
        range: new monaco.Range(ln, 1, ln, 1),
        options: {
          isWholeLine: true,
          className: "wb-monaco-diff-add-line",
          linesDecorationsClassName: "wb-monaco-diff-add-gutter",
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      });
    }
    for (const ln of deletedAfterLines ?? []) {
      if (!Number.isFinite(ln) || ln < 1 || ln > maxLine) continue;
      if (addedSet.has(ln)) continue;
      nextDecorations.push({
        range: new monaco.Range(ln, 1, ln, 1),
        options: {
          isWholeLine: false,
          linesDecorationsClassName: "wb-monaco-diff-del-gutter",
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      });
    }
    collection.set(nextDecorations);
  }, [addedLines, deletedAfterLines, value]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !initialLine || initialLine <= 0) return;
    applyLineRangeSelection(monaco, editor, initialLine, initialEndLine);
  }, [initialLine, initialEndLine, selectionNonce]);

  const submitInline = () => {
    if (!inlinePrompt || !inlineInput.trim()) return;
    const text = inlineInput.trim();
    if (onInlineRef.current) {
      onInlineRef.current(text, inlinePrompt.selectionText, inlinePrompt.startLine, inlinePrompt.endLine);
    } else {
      window.dispatchEvent(
        new CustomEvent("app:inline-prompt", {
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
    <div className="monaco-code-preview__root">
      {inlinePrompt && (
        <div
          role="dialog"
          aria-label="Inline AI edit prompt"
          className="monaco-inline-prompt"
        >
          <input
            type="text"
            autoFocus
            className="monaco-inline-prompt__input"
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
          />
          <button
            type="button"
            className="monaco-inline-prompt__submit"
            onClick={submitInline}
          >
            Ask AI
          </button>
          <button
            type="button"
            className="monaco-inline-prompt__close"
            onClick={() => setInlinePrompt(null)}
            aria-label="Close inline AI prompt"
          >
            ×
          </button>
        </div>
      )}
      <div ref={hostRef} className={className ? `${className} monaco-code-preview__host` : "monaco-code-preview__host"} data-testid="monaco-code-preview" />
    </div>
  );
}
