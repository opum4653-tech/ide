/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import type * as Monaco from "monaco-editor";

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

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;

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
      const origModel = monaco.editor.createModel(original, language);
      const modModel = monaco.editor.createModel(modified, language);
      diffEditor.setModel({ original: origModel, modified: modModel });
      diffRef.current = diffEditor;
      modelsRef.current = { orig: origModel, mod: modModel };

      resizeObserver = new ResizeObserver(() => diffEditor.layout());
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
      diffRef.current?.dispose();
      diffRef.current = null;
      modelsRef.current?.orig.dispose();
      modelsRef.current?.mod.dispose();
      modelsRef.current = null;
    };
  }, [filename, language, original, modified]);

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
