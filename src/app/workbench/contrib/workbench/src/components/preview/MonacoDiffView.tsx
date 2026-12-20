/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import type * as Monaco from "monaco-editor";
import { Tabs, TabsList, TabsTrigger } from "@app/ui-primitives";
import { MonacoCodePreview } from "./MonacoCodePreview";
import { configureMonacoWorkers } from "./monacoWorkers";

export type DiffThreeWayMode = "diff" | "original" | "modified";

export interface MonacoDiffViewProps {
  original: string;
  modified: string;
  language?: string;
  filename?: string;
  className?: string;
  renderSideBySide?: boolean;
  hideUnchangedRegions?: boolean;
  compactGutter?: boolean;
  showModeToggle?: boolean;
  minHeight?: number;
  maxHeight?: number;
  autoHeight?: boolean;
}

export function MonacoDiffView({
  original,
  modified,
  language = "plaintext",
  filename,
  className,
  renderSideBySide = true,
  hideUnchangedRegions = false,
  compactGutter = false,
  showModeToggle = true,
  minHeight = 360,
  maxHeight,
  autoHeight = false,
}: MonacoDiffViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const diffRef = useRef<Monaco.editor.IStandaloneDiffEditor | null>(null);
  const modelsRef = useRef<{ orig: Monaco.editor.ITextModel; mod: Monaco.editor.ITextModel } | null>(null);
  const [failed, setFailed] = useState(false);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<DiffThreeWayMode>("diff");

  const latestValuesRef = useRef({ original, modified });
  latestValuesRef.current = { original, modified };
  const sideBySideRef = useRef(renderSideBySide);
  sideBySideRef.current = renderSideBySide;
  const hideUnchangedRef = useRef(hideUnchangedRegions);
  hideUnchangedRef.current = hideUnchangedRegions;
  const compactRef = useRef(compactGutter);
  compactRef.current = compactGutter;
  const boundsRef = useRef({ autoHeight, minHeight, maxHeight });
  boundsRef.current = { autoHeight, minHeight, maxHeight };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;
    let origSizeSub: Monaco.IDisposable | null = null;
    let modSizeSub: Monaco.IDisposable | null = null;
    let diffUpdateSub: Monaco.IDisposable | null = null;

    configureMonacoWorkers();

    void import("monaco-editor").then((monaco) => {
      if (disposed || !hostRef.current) return;
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      const diffEditor = monaco.editor.createDiffEditor(host, {
        readOnly: true,
        renderSideBySide: sideBySideRef.current,
        hideUnchangedRegions: hideUnchangedRef.current ? { enabled: true } : undefined,
        compactMode: compactRef.current,
        renderMarginRevertIcon: !compactRef.current,
        renderGutterMenu: !compactRef.current,
        renderOverviewRuler: !compactRef.current,
        glyphMargin: !compactRef.current,
        folding: !compactRef.current,
        lineNumbersMinChars: compactRef.current ? 3 : 5,
        lineDecorationsWidth: compactRef.current ? 4 : 10,
        experimental: compactRef.current ? { useTrueInlineView: true } : undefined,
        automaticLayout: true,
        scrollBeyondLastLine: false,
        minimap: { enabled: false },
        scrollbar: { alwaysConsumeMouseWheel: false },
        theme: isDark ? "vs-dark" : "vs",
        ariaLabel: filename ? `Diff view: ${filename}` : "File diff view",
      });
      const origModel = monaco.editor.createModel(latestValuesRef.current.original, language);
      const modModel = monaco.editor.createModel(latestValuesRef.current.modified, language);
      diffEditor.setModel({ original: origModel, modified: modModel });
      diffRef.current = diffEditor;
      modelsRef.current = { orig: origModel, mod: modModel };

      const syncContentHeight = () => {
        if (disposed || !boundsRef.current.autoHeight) return;
        const origH = diffEditor.getOriginalEditor().getContentHeight();
        const modH = diffEditor.getModifiedEditor().getContentHeight();
        const rawH = Math.max(origH, modH) + 20;
        const minH = boundsRef.current.minHeight;
        const maxH = boundsRef.current.maxHeight ?? rawH;
        const clamped = Math.max(minH, Math.min(rawH, maxH));
        setMeasuredHeight(clamped);
        diffEditor.layout();
      };
      if (boundsRef.current.autoHeight) {
        syncContentHeight();
        origSizeSub = diffEditor.getOriginalEditor().onDidContentSizeChange(syncContentHeight);
        modSizeSub = diffEditor.getModifiedEditor().onDidContentSizeChange(syncContentHeight);
        diffUpdateSub = diffEditor.onDidUpdateDiff(() => {
          syncContentHeight();
          window.requestAnimationFrame(() => {
            if (!disposed) diffEditor.layout();
          });
        });
      }

      resizeObserver = new ResizeObserver(() => {
        if (!disposed) diffEditor.layout();
      });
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
      console.error("[MonacoDiffView] mount failed:", err);
      if (!disposed) setFailed(true);
    });

    return () => {
      disposed = true;
      diffUpdateSub?.dispose();
      origSizeSub?.dispose();
      modSizeSub?.dispose();
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      const editor = diffRef.current;
      const models = modelsRef.current;
      diffRef.current = null;
      modelsRef.current = null;
      // Detach models BEFORE disposing editor/models so async diff workers cannot read a disposed model's toUri
      if (editor) {
        try {
          editor.setModel(null);
        } catch {
          // ignore already disposed editor
        }
        try {
          editor.dispose();
        } catch {
          // ignore already disposed editor
        }
      }
      if (models) {
        try {
          models.orig.dispose();
        } catch {
          // ignore
        }
        try {
          models.mod.dispose();
        } catch {
          // ignore
        }
      }
    };
  }, [filename, language, viewMode]);

  useEffect(() => {
    diffRef.current?.updateOptions({
      renderSideBySide,
      hideUnchangedRegions: hideUnchangedRegions ? { enabled: true } : { enabled: false },
    });
    const raf = window.requestAnimationFrame(() => {
      diffRef.current?.layout();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [renderSideBySide, hideUnchangedRegions]);

  useEffect(() => {
    if (!autoHeight || measuredHeight === null) return;
    const raf = window.requestAnimationFrame(() => {
      diffRef.current?.layout();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [autoHeight, measuredHeight]);

  useEffect(() => {
    const models = modelsRef.current;
    if (!models) return;
    if (models.orig.getValue() !== original) models.orig.setValue(original);
    if (models.mod.getValue() !== modified) models.mod.setValue(modified);
    const raf = window.requestAnimationFrame(() => {
      diffRef.current?.layout();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [original, modified]);

  if (failed) {
    return (
      <pre className={className}>
        <code>{viewMode === "original" ? original : modified}</code>
      </pre>
    );
  }

  return (
    <div className="monaco-diff-shell" data-testid="monaco-diff-shell">
      {showModeToggle && !compactGutter && (
        <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as DiffThreeWayMode)}>
          <TabsList className="monaco-diff-shell__tabs" aria-label="Diff view mode">
            {(["diff", "original", "modified"] as const).map((mode) => (
              <TabsTrigger
                key={mode}
                value={mode}
                className={
                  "monaco-diff-shell__tab" + (viewMode === mode ? " monaco-diff-shell__tab--active" : "")
                }
                data-testid={`monaco-diff-tab-${mode}`}
              >
                {mode === "diff" ? "Diff" : mode === "original" ? "Original" : "Modified"}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      {viewMode === "diff" ? (
        <div
          ref={hostRef}
          className={className}
          style={{
            width: "100%",
            flex: "1 1 0",
            height: autoHeight && measuredHeight !== null ? `${measuredHeight}px` : "100%",
            minHeight,
          }}
          data-testid="monaco-diff-view"
        />
      ) : (
        <div
          className={className}
          style={{ width: "100%", flex: "1 1 0", minHeight }}
          data-testid={`monaco-diff-${viewMode}-view`}
        >
          <MonacoCodePreview
            value={viewMode === "original" ? original : modified}
            language={language}
            filename={filename}
            readOnly
          />
        </div>
      )}
    </div>
  );
}
