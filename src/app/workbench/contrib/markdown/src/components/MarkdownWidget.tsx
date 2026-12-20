/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useId, useMemo, useRef, useState } from "react";

const SANDBOX_FLAGS = "allow-scripts allow-forms";
const MIN_WIDGET_HEIGHT = 48;
const MAX_INLINE_WIDGET_HEIGHT = 460;

export interface MarkdownWidgetProps {
  html: string;
  title?: string;
  theme?: "light" | "dark";
  inline?: boolean;
}

function readHostThemeCssVars(): Record<string, string> {
  if (typeof window === "undefined" || typeof document === "undefined") return {};
  const cs = getComputedStyle(document.documentElement);
  const pick = (name: string) => cs.getPropertyValue(name).trim();
  const pairs: Array<[string, string]> = [
    ["--background", pick("--wb-bg-primary")],
    ["--content", pick("--wb-bg-primary")],
    ["--card", pick("--wb-card-bg") || pick("--wb-bg-secondary")],
    ["--sidebar", pick("--wb-sidebar-bg")],
    ["--card-border", pick("--wb-border-default")],
    ["--border", pick("--wb-border-default")],
    ["--foreground", pick("--wb-text-strong")],
    ["--muted-foreground", pick("--wb-text-medium")],
    ["--placeholder", pick("--wb-text-muted")],
    ["--primary", pick("--wb-accent")],
    ["--primary-foreground", pick("--wb-accent-fg")],
    ["--accent", pick("--wb-accent")],
    ["--link", pick("--md-link") || pick("--wb-accent")],
    ["--success", pick("--wb-status-success")],
    ["--warning", pick("--wb-status-warning")],
    ["--error", pick("--wb-status-error")],
  ];
  const vars: Record<string, string> = {};
  for (const [key, val] of pairs) {
    if (val) vars[key] = val;
  }
  return vars;
}

function serializeRootCssVars(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([k, v]) => `${k}:${v};`)
    .join("");
}

function buildWidgetDocument(
  rawHtml: string,
  widgetId: string,
  theme: "light" | "dark",
  cssVarsText: string,
): string {
  const trimmed = rawHtml.trim();
  const isFullHtml = /<!doctype\s+html|<html[\s>]/i.test(trimmed);
  const resizeScript = `<script>(function(){var id=${JSON.stringify(widgetId)};function report(){var h=Math.max(document.documentElement?document.documentElement.scrollHeight:0,document.body?document.body.scrollHeight:0);if(h>0&&window.parent){window.parent.postMessage({type:"ninsor-widget-height",id:id,height:h},"*");}}window.addEventListener("load",report);if(typeof ResizeObserver!=="undefined"){var ro=new ResizeObserver(report);ro.observe(document.documentElement);if(document.body)ro.observe(document.body);}report();setTimeout(report,60);})();</script>`;
  const baseHeadStyle = `<style>:root{${cssVarsText}color-scheme:${theme};}html,body{margin:0;padding:0;background:transparent;color:var(--foreground,inherit);font:14px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-x:auto;}img,svg,canvas{max-width:100%;}</style>`;

  if (isFullHtml) {
    let doc = trimmed;
    if (/<html([^>]*)>/i.test(doc)) {
      doc = doc.replace(/<html([^>]*)>/i, `<html$1 class="${theme}">`);
    }
    if (/<head[^>]*>/i.test(doc)) {
      doc = doc.replace(/<head[^>]*>/i, (m) => `${m}${baseHeadStyle}`);
    } else {
      doc = doc.replace(/<html[^>]*>/i, (m) => `${m}<head>${baseHeadStyle}</head>`);
    }
    if (/<\/body>/i.test(doc)) {
      return doc.replace(/<\/body>/i, `${resizeScript}</body>`);
    }
    return `${doc}${resizeScript}`;
  }

  return `<!doctype html><html class="${theme}"><head><meta charset="utf-8">${baseHeadStyle}</head><body>${trimmed}${resizeScript}</body></html>`;
}

export const MarkdownWidget = memo(function MarkdownWidget({
  html,
  title = "Interactive preview",
  theme = "light",
  inline = true,
}: MarkdownWidgetProps) {
  const widgetId = useId();
  const [height, setHeight] = useState<number>(inline ? 180 : 420);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  const srcDoc = useMemo(() => {
    const vars = serializeRootCssVars(readHostThemeCssVars());
    return buildWidgetDocument(html, widgetId, theme, vars);
  }, [html, theme, widgetId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (frameRef.current && event.source !== frameRef.current.contentWindow) return;
      const data = event.data as { type?: unknown; id?: unknown; height?: unknown } | null;
      if (!data || data.type !== "ninsor-widget-height" || data.id !== widgetId) return;
      if (typeof data.height !== "number" || !Number.isFinite(data.height)) return;
      const clamped = inline
        ? Math.max(MIN_WIDGET_HEIGHT, Math.min(MAX_INLINE_WIDGET_HEIGHT, Math.ceil(data.height)))
        : Math.max(MIN_WIDGET_HEIGHT, Math.ceil(data.height));
      setHeight(clamped);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [inline, widgetId]);

  return (
    <div className={inline ? "md-widget" : "md-widget md-widget--full"} data-testid="markdown-widget">
      <iframe
        ref={frameRef}
        className="md-widget__frame"
        title={title}
        sandbox={SANDBOX_FLAGS}
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        style={inline ? { height: `${height}px` } : { height: "100%", minHeight: `${height}px` }}
      />
    </div>
  );
});

export const MarkdownEmbedFrame = memo(function MarkdownEmbedFrame({
  src,
  title,
  theme = "light",
  resolveArtifactHtml,
}: {
  src?: string;
  title?: string;
  theme?: "light" | "dark";
  resolveArtifactHtml?: (src: string) => Promise<string | null>;
}) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!src || !resolveArtifactHtml) {
      setError("Interactive embed source unavailable.");
      return;
    }
    setHtml(null);
    setError(null);
    void resolveArtifactHtml(src)
      .then((content) => {
        if (cancelled) return;
        if (typeof content === "string" && content.trim()) {
          setHtml(content);
        } else {
          setError("Embedded artifact is empty.");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [resolveArtifactHtml, src]);

  if (error) {
    return <div className="md-widget__error" data-testid="markdown-widget-error">{error}</div>;
  }
  if (html === null) {
    return null;
  }
  return <MarkdownWidget html={html} title={title || src || "Embedded widget"} theme={theme} inline />;
});
