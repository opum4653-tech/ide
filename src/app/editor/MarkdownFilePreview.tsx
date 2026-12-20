/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { Markdown } from "@app/ui-markdown";
import { createMarkdownHostConfig } from "@/lib/markdown/markdownHost";

function readDocumentThemeMode(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  const attr = document.documentElement.getAttribute("data-theme");
  return attr === "dark" ? "dark" : "light";
}

export interface MarkdownFilePreviewProps {
  path: string;
  content: string;
  cwd?: string;
  onToast?: (msg: string) => void;
}

/**
 * Renders workspace Markdown files as formatted GitHub-style documents using the canonical `@app/ui-markdown` pipeline.
 */
export function MarkdownFilePreview({ path, content, cwd, onToast }: MarkdownFilePreviewProps) {
  const [theme, setTheme] = useState<"light" | "dark">(readDocumentThemeMode);

  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    const sync = () => setTheme(readDocumentThemeMode());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  const config = useMemo(
    () =>
      createMarkdownHostConfig({
        cwd,
        currentFilePath: path,
        onToast,
      }),
    [cwd, path, onToast],
  );

  return (
    <div className="workspace-markdown-preview" data-testid="workspace-markdown-preview">
      <Markdown complete documentMode theme={theme} config={config}>
        {content}
      </Markdown>
    </div>
  );
}
