/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef, type ReactElement } from "react";
import { invoke } from "@ninide/platform/electron-api";
import { useT } from "@ninide/ui-locale/client";

export interface CanvasSandboxFrameProps {
  kind: "html" | "react" | "svg";
  content: string;
   
  fallback?: ReactElement | null;
}

const IFRAME_SANDBOX = "allow-scripts allow-forms allow-modals allow-popups";

const REACT_IMPORTMAP = {
  imports: {
    react: "https://esm.sh/react@18.3.1",
    "react-dom/client": "https://esm.sh/react-dom@18.3.1/client",
  },
};

function encodeSource(content: string): string {
  const bytes = new TextEncoder().encode(content);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function buildSrcdoc(
  kind: "html" | "react" | "svg",
  content: string,
  reactLoadFailed: string,
): string {
  if (kind === "svg") {
    return `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:transparent}
svg{max-width:100%;max-height:100%}</style></head>
<body>${content}</body></html>`;
  }
  if (kind === "html") {

    return `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;padding:16px;font:14px/1.6 system-ui,sans-serif}</style></head>
<body>${content}</body></html>`;
  }
  const boot = `
const source = atob(document.body.dataset.canvasSource);
const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
const mount = document.getElementById("root");
const { createRoot } = await import("react-dom/client");
const React = await import("react");
try {
  const mod = await import(url);
  createRoot(mount).render(React.createElement(mod.default));
} catch (e) {
  mount.textContent = ${JSON.stringify(reactLoadFailed)} + String(e);
}`;
  return `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">${JSON.stringify(REACT_IMPORTMAP)}</script>
<style>html,body{margin:0;height:100%;background:transparent}
#root{height:100%}</style></head>
<body data-canvas-source="${encodeSource(content)}"><div id="root"></div>
<script type="module">${boot}</script>
</body></html>`;
}

function toDataUrl(html: string): string {
  const bytes = new TextEncoder().encode(html);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:text/html;charset=utf-8;base64,${btoa(binary)}`;
}

export function CanvasSandboxFrame({ kind, content }: CanvasSandboxFrameProps) {
  const previewTitle = useT("conversation.canvas.previewTitle");
  const reactLoadFailed = useT("conversation.canvas.reactLoadFailed");
  const src = useMemo(
    () => toDataUrl(buildSrcdoc(kind, content, reactLoadFailed)),
    [kind, content, reactLoadFailed],
  );
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;
    const onLoad = () => {
      const doc = frame.contentDocument;
      if (!doc) return;
      doc.addEventListener("click", (event) => {
        const anchor = (event.target as HTMLElement | null)?.closest?.("a");
        const href = anchor?.getAttribute("href");
        if (!href) return;
        if (!/^https?:\/\//i.test(href)) return;
        event.preventDefault();
        void invoke("open_url", { url: href });
      });
    };
    frame.addEventListener("load", onLoad);
    return () => frame.removeEventListener("load", onLoad);
  }, [src]);

  return (
    <iframe
      ref={frameRef}
      className="canvas-panel__frame"
      title={previewTitle}
      data-testid="canvas-sandbox-frame"
      data-canvas-kind={kind}
       
      sandbox={IFRAME_SANDBOX}
      referrerPolicy="no-referrer"
      src={src}
    />
  );
}

export default CanvasSandboxFrame;
