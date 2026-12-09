/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import type * as Monaco from "monaco-editor";
import { configureMonacoWorkers } from "./monacoWorkers";

export interface MonacoDiffViewProps {
  original: string;
  modified: string;
  language?: string;
  filename?: string;
  className?: string;
}

export function MonacoDiffView({
  original,
  modified,
  language = "plaintext",
  filename,
  className,
}: MonacoDiffViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const diffRef = useRef<Monaco.editor.IStandaloneDiffEditor | null>(null);
  const modelsRef = useRef<{ orig: Monaco.editor.ITextModel; mod: Monaco.editor.ITextModel } | null>(null);
  const [failed, setFailed] = useState(false);

  const latestValuesRef = useRef({ original, modified });
  latestValuesRef.current = { original, modified };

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
      const diffEditor = monaco.editor.createDiffEditor(host, {
        readOnly: true,
        renderSideBySide: true,
        automaticLayout: false,
        scrollBeyondLastLine: false,
        minimap: { enabled: false },
        theme: isDark ? "vs-dark" : "vs",
        ariaLabel: filename ? `Diff view: ${filename}` : "File diff view",
      });
      const origModel = monaco.editor.createModel(latestValuesRef.current.original, language);
      const modModel = monaco.editor.createModel(latestValuesRef.current.modified, language);
      diffEditor.setModel({ original: origModel, modified: modModel });
      diffRef.current = diffEditor;
      modelsRef.current = { orig: origModel, mod: modModel };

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
  }, [filename, language]);

  useEffect(() => {
    const models = modelsRef.current;
    if (!models) return;
    if (models.orig.getValue() !== original) models.orig.setValue(original);
    if (models.mod.getValue() !== modified) models.mod.setValue(modified);
  }, [original, modified]);

  if (failed) {
    return (
      <pre className={className}>
        <code>{modified}</code>
      </pre>
    );
  }

  return (
    <div
      ref={hostRef}
      className={className}
      style={{ width: "100%", height: "100%", minHeight: 360 }}
      data-testid="monaco-diff-view"
    />
  );
}
