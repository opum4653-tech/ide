/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState, type ComponentProps, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Markdown } from "@ninide/ui-markdown";

export const MAX_MARKDOWN_CHARS = 250_000;

export interface SafeMarkdownBodyProps
  extends Omit<ComponentProps<typeof Markdown>, "children" | "className"> {
  children: string;
   
  className?: string;
   
  t?: (key: string, params?: Record<string, string | number>) => string;
   
  threshold?: number;
}

function formatBytes(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} MB`;
  if (n >= 1000) return `${Math.round(n / 1000)} KB`;
  return `${n} B`;
}

export function SafeMarkdownBody({
  children,
  className,
  t,
  threshold = MAX_MARKDOWN_CHARS,
  ...rest
}: SafeMarkdownBodyProps): ReactNode {
  const [showRaw, setShowRaw] = useState(false);

  if (children.length <= threshold) {
    return (
      <div className={className}>
        <Markdown {...rest}>{children}</Markdown>
      </div>
    );
  }

  if (!showRaw) {
    return (
      <button
        type="button"
        onClick={() => setShowRaw(true)}
        className={`safe-md-reveal${className ? ` ${className}` : ""}`}
        data-testid="safe-md-reveal"
        aria-label={t?.("i18n.largeMessageReveal", { size: formatBytes(children.length) }) ?? `Large message — ${ formatBytes(children.length)} — click to reveal raw text`}
        style={{
          display: "block",
          width: "100%",
          margin: "4px 0",
          padding: "7px 10px",
          border: "1px solid var(--wb-border-default, var(--border))",
          borderRadius: 6,
          background: "var(--wb-bg-panel, var(--bg-panel))",
          color: "var(--wb-text-muted, var(--text-muted))",
          cursor: "pointer",
          fontSize: 12,
          textAlign: "left",
        }}
      >
        <AlertTriangle size={14} aria-hidden="true" />{" "}
        {t?.("i18n.largeMessageReveal", { size: formatBytes(children.length) }) ??
          `Large message — ${formatBytes(children.length)} — click to reveal raw text`}
      </button>
    );
  }

  return (
    <div
      className={`safe-md-raw${className ? ` ${className}` : ""}`}
      data-testid="safe-md-raw"
      style={{ maxHeight: 420, overflow: "auto", fontSize: 12, lineHeight: 1.5 }}
    >
      <pre
        style={{
          margin: 0,
          padding: "8px 10px",
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
          fontFamily: "var(--wb-font-mono, var(--font-mono))",
          color: "var(--wb-text-muted, var(--text-muted))",
        }}
      >
        {children}
      </pre>
    </div>
  );
}
