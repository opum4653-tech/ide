/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { localize } from "@app/nls";
import { CodeBlockActions } from "./CodeBlockActions";
import { SkeletonShapeBlock } from "@app/primitives";
import type { MarkdownConfig } from "../controller/types";

type Props = {
  content?: string;
  complete?: boolean;
  language?: string;
  theme?: "light" | "dark";
  children?: ReactNode;
  onDownloadMermaid?: MarkdownConfig["onDownloadMermaid"];
  onPreviewMermaid?: MarkdownConfig["onPreviewMermaid"];
  codeBlockActions?: MarkdownConfig["codeBlockActions"];
  requestId?: string;
  onCodeBlockAction?: MarkdownConfig["onCodeBlockAction"];
  expandThreshold?: number;
};

export const MarkdownPreMermaid = memo(function MarkdownPreMermaid({
  content = "",
  complete = true,
  language = "mermaid",
  theme = "light",
  children,
  onDownloadMermaid,
  codeBlockActions,
  requestId,
  onCodeBlockAction,
}: Props) {
  const reactId = useId().replace(/:/g, "");
  const [mode, setMode] = useState<"diagram" | "code">("diagram");
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  const code = content || "";

  useEffect(() => {
    if (!complete || mode !== "diagram" || !code.trim()) {
      setSvg(null);
      setError(null);
      setRendering(false);
      return;
    }

    let cancelled = false;
    setRendering(true);
    setError(null);

    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: theme === "dark" ? "dark" : "default",
          fontFamily: "inherit",
        });
        const id = `md-mermaid-${reactId}-${Date.now()}`;
        const { svg: rendered } = await mermaid.render(id, code);
        if (!cancelled) {
          setSvg(rendered);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSvg(null);
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [complete, mode, code, theme, reactId]);

  const handleDownload = useMemo(() => {
    return () => {
      if (!svg) return;
      if (onDownloadMermaid) {
        onDownloadMermaid(svg, code);
        return;
      }
      try {
        const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "diagram.svg";
        a.click();
        URL.revokeObjectURL(url);
      } catch {
         
      }
    };
  }, [svg, code, onDownloadMermaid]);

  const showSource = mode === "code" || !!error;

  return (
    <div className="md-code-wrapper md-mermaid-wrapper">
      <div className="md-code-container">
        <div className="md-code-header">
          <strong className="md-code-lang">mermaid</strong>
          <div className="md-mermaid-toolbar">
            {complete ? (
              <button
                type="button"
                className="md-code-action"
                onClick={() => setMode((m) => (m === "diagram" ? "code" : "diagram"))}
                title={mode === "diagram" ? localize("markdown.mermaid.viewSource", "View source") : localize("markdown.mermaid.viewDiagram", "View diagram")}
              >
                <span className="md-code-action-label">
                  {mode === "diagram" ? localize("markdown.mermaid.sourceLabel", "Source") : localize("markdown.mermaid.diagramLabel", "Diagram")}
                </span>
              </button>
            ) : (
              <span className="md-mermaid-pending">{localize("markdown.mermaid.generating", "Generating…")}</span>
            )}
            {svg ? (
              <button
                type="button"
                className="md-code-action"
                onClick={handleDownload}
                title={localize("markdown.mermaid.downloadSvg", "Download SVG")}
              >
                <span className="md-code-action-label">{localize("markdown.mermaid.download", "Download")}</span>
              </button>
            ) : null}
            <CodeBlockActions
              code={code}
              language={language}
              actions={codeBlockActions}
              requestId={requestId}
              onAction={onCodeBlockAction}
              copyIconOnly
            />
          </div>
        </div>

        {showSource ? (
          <pre className="md-code-pre md-mermaid-source">
            {children ?? <code className="language-mermaid">{code}</code>}
            {error ? <div className="md-mermaid-error">{localize("markdown.mermaid.renderFailed", "Mermaid render failed")}: {error}</div> : null}
          </pre>
        ) : !complete || rendering ? (
          <div className="md-mermaid-loading" role="status" aria-busy="true" aria-label={localize("markdown.mermaid.generating", "Generating…")}>
            <SkeletonShapeBlock shape="chart" />
          </div>
        ) : svg ? (
          <div
            className="md-mermaid-diagram"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <pre className="md-code-pre">
            <code className="language-mermaid">{code}</code>
          </pre>
        )}
      </div>
    </div>
  );
});
