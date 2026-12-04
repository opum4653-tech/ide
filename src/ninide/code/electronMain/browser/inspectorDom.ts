/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebContents } from "electron";
import type { BrowserCdpBridge } from "./cdp";
import { redactText } from "./redaction";
import type { BrowserInspectedElement } from "./types";

const HIGHLIGHT_CONFIG = {
  showInfo: true,
  showStyles: true,
  showRulers: false,
  contentColor: { r: 66, g: 133, b: 244, a: 0.25 },
  paddingColor: { r: 34, g: 197, b: 94, a: 0.2 },
  borderColor: { r: 245, g: 158, b: 11, a: 0.28 },
  marginColor: { r: 249, g: 115, b: 22, a: 0.2 },
};

const KEY_COMPUTED_PROPS = new Set([
  "display", "position", "top", "right", "bottom", "left", "width", "height",
  "min-width", "max-width", "margin", "padding", "box-sizing", "flex-direction",
  "justify-content", "align-items", "gap", "grid-template-columns", "color",
  "background-color", "border", "border-radius", "font-family", "font-size",
  "font-weight", "line-height", "overflow", "overflow-x", "opacity", "visibility", "z-index",
]);

function formatQuadDelta(outer?: number[], inner?: number[]): string {
  if (!Array.isArray(outer) || !Array.isArray(inner) || outer.length < 8 || inner.length < 8) return "0";
  const top = Math.max(0, Math.round(inner[1] - outer[1]));
  const right = Math.max(0, Math.round(outer[2] - inner[2]));
  const bottom = Math.max(0, Math.round(outer[5] - inner[5]));
  const left = Math.max(0, Math.round(inner[0] - outer[0]));
  return `${top}px ${right}px ${bottom}px ${left}px`;
}

export async function setOverlayInspectMode(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  enabled: boolean,
): Promise<boolean> {
  await cdp.attach(tabId, wc);
  await cdp.sendCdp(tabId, wc, "DOM.enable").catch(() => {});
  await cdp.sendCdp(tabId, wc, "CSS.enable").catch(() => {});
  await cdp.sendCdp(tabId, wc, "Overlay.enable").catch(() => {});
  await cdp.sendCdp(tabId, wc, "Overlay.setInspectMode", {
    mode: enabled ? "searchForNode" : "none",
    highlightConfig: HIGHLIGHT_CONFIG,
  });
  if (!enabled) {
    await cdp.sendCdp(tabId, wc, "Overlay.hideHighlight").catch(() => {});
  }
  return enabled;
}

async function resolveNodeId(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  opts: { selector?: string; nodeId?: number; backendNodeId?: number; x?: number; y?: number },
): Promise<{ nodeId: number; backendNodeId?: number }> {
  await cdp.attach(tabId, wc);
  await cdp.sendCdp(tabId, wc, "DOM.enable").catch(() => {});
  await cdp.sendCdp(tabId, wc, "CSS.enable").catch(() => {});
  await cdp.sendCdp(tabId, wc, "Overlay.enable").catch(() => {});
  const doc = await cdp.sendCdp<{ root?: { nodeId?: number } }>(tabId, wc, "DOM.getDocument", { depth: 1 });
  const rootNodeId = doc.root?.nodeId;

  if (typeof opts.nodeId === "number" && opts.nodeId > 0) {
    return { nodeId: opts.nodeId, backendNodeId: opts.backendNodeId };
  }
  if (typeof opts.backendNodeId === "number" && opts.backendNodeId > 0) {
    const pushed = await cdp.sendCdp<{ nodeIds?: number[] }>(tabId, wc, "DOM.pushNodesByBackendIdsToFrontend", {
      backendNodeIds: [opts.backendNodeId],
    });
    const nid = pushed.nodeIds?.[0];
    if (nid && nid > 0) return { nodeId: nid, backendNodeId: opts.backendNodeId };
  }
  if (opts.selector && rootNodeId) {
    const found = await cdp.sendCdp<{ nodeId?: number }>(tabId, wc, "DOM.querySelector", {
      nodeId: rootNodeId,
      selector: opts.selector,
    });
    if (found.nodeId && found.nodeId > 0) return { nodeId: found.nodeId };
  }
  if (typeof opts.x === "number" && typeof opts.y === "number") {
    const loc = await cdp.sendCdp<{ nodeId?: number; backendNodeId?: number }>(tabId, wc, "DOM.getNodeForLocation", {
      x: Math.round(opts.x),
      y: Math.round(opts.y),
      includeUserAgentShadowDOM: false,
    });
    if (loc.nodeId && loc.nodeId > 0) return { nodeId: loc.nodeId, backendNodeId: loc.backendNodeId };
    if (loc.backendNodeId && loc.backendNodeId > 0) {
      const pushed = await cdp.sendCdp<{ nodeIds?: number[] }>(tabId, wc, "DOM.pushNodesByBackendIdsToFrontend", {
        backendNodeIds: [loc.backendNodeId],
      });
      const nid = pushed.nodeIds?.[0];
      if (nid && nid > 0) return { nodeId: nid, backendNodeId: loc.backendNodeId };
    }
  }
  throw new Error("Target DOM element could not be resolved");
}

export async function highlightDomElement(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  opts: { selector?: string; nodeId?: number; backendNodeId?: number; x?: number; y?: number; durationMs?: number },
): Promise<{ ok: boolean; nodeId: number }> {
  const resolved = await resolveNodeId(cdp, tabId, wc, opts);
  await cdp.sendCdp(tabId, wc, "Overlay.highlightNode", {
    nodeId: resolved.nodeId,
    highlightConfig: HIGHLIGHT_CONFIG,
  });
  const duration = Math.max(0, Math.min(15_000, opts.durationMs ?? 2_500));
  if (duration > 0) {
    setTimeout(() => {
      if (!wc.isDestroyed()) {
        void cdp.sendCdp(tabId, wc, "Overlay.hideHighlight").catch(() => {});
      }
    }, duration);
  }
  return { ok: true, nodeId: resolved.nodeId };
}

export async function inspectDomElement(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  opts: { selector?: string; nodeId?: number; backendNodeId?: number; x?: number; y?: number },
): Promise<BrowserInspectedElement> {
  const { nodeId, backendNodeId } = await resolveNodeId(cdp, tabId, wc, opts);
  await cdp
    .sendCdp(tabId, wc, "Overlay.highlightNode", {
      nodeId,
      highlightConfig: HIGHLIGHT_CONFIG,
    })
    .catch(() => {});

  const resolvedObj = await cdp.sendCdp<{ object?: { objectId?: string } }>(tabId, wc, "DOM.resolveNode", { nodeId });
  const objectId = resolvedObj.object?.objectId;

  let domMeta: {
    tagName: string;
    selector: string;
    textExcerpt: string;
    attributes: Record<string, string>;
    bounds: { x: number; y: number; width: number; height: number };
    accessible?: { role?: string; name?: string };
  } = {
    tagName: "element",
    selector: opts.selector ?? "",
    textExcerpt: "",
    attributes: {},
    bounds: { x: 0, y: 0, width: 0, height: 0 },
  };

  if (objectId) {
    try {
      const fnRes = await cdp.sendCdp<{ result?: { value?: typeof domMeta } }>(tabId, wc, "Runtime.callFunctionOn", {
        objectId,
        returnByValue: true,
        functionDeclaration: `function() {
          const el = this;
          if (!el || el.nodeType !== 1) {
            return { tagName: 'node', selector: '', textExcerpt: '', attributes: {}, bounds: { x: 0, y: 0, width: 0, height: 0 } };
          }
          const buildSelector = (node) => {
            if (node.id) return '#' + CSS.escape(node.id);
            const testId = node.getAttribute('data-testid');
            if (testId) return '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
            const parts = [];
            let cur = node;
            while (cur && cur.nodeType === 1 && parts.length < 5) {
              let seg = cur.tagName.toLowerCase();
              if (cur.id) { parts.unshift('#' + CSS.escape(cur.id)); break; }
              if (cur.parentElement) {
                const sibs = Array.from(cur.parentElement.children).filter(s => s.tagName === cur.tagName);
                if (sibs.length > 1) seg += ':nth-of-type(' + (sibs.indexOf(cur) + 1) + ')';
              }
              parts.unshift(seg);
              cur = cur.parentElement;
            }
            return parts.join(' > ');
          };
          const attrs = {};
          const isPwd = (el.getAttribute('type') || '').toLowerCase() === 'password';
          for (const a of Array.from(el.attributes)) {
            attrs[a.name] = a.name.toLowerCase() === 'value' && isPwd ? '***' : a.value.slice(0, 180);
          }
          const r = el.getBoundingClientRect();
          const role = el.getAttribute('role') || el.tagName.toLowerCase();
          const accName = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('alt') || el.getAttribute('placeholder') || '').trim().slice(0, 140);
          return {
            tagName: el.tagName.toLowerCase(),
            selector: buildSelector(el),
            textExcerpt: (el.innerText || el.textContent || '').trim().slice(0, 400),
            attributes: attrs,
            bounds: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
            accessible: { role, name: accName },
          };
        }`,
      });
      if (fnRes.result?.value) {
        domMeta = fnRes.result.value;
      }
    } finally {
      await cdp.sendCdp(tabId, wc, "Runtime.releaseObject", { objectId }).catch(() => {});
    }
  }

  const [boxRaw, computedRaw, matchedRaw, outerRaw] = await Promise.all([
    cdp.sendCdp<{
      model?: { width?: number; height?: number; margin?: number[]; padding?: number[]; border?: number[]; content?: number[] };
    }>(tabId, wc, "DOM.getBoxModel", { nodeId }).catch(() => ({ model: undefined })),
    cdp.sendCdp<{ computedStyle?: Array<{ name: string; value: string }> }>(tabId, wc, "CSS.getComputedStyleForNode", { nodeId }).catch(() => ({ computedStyle: [] })),
    cdp.sendCdp<{
      matchedCSSRules?: Array<{
        rule?: {
          origin?: string;
          selectorList?: { text?: string };
          style?: { cssProperties?: Array<{ name: string; value: string; disabled?: boolean }> };
        };
      }>;
    }>(tabId, wc, "CSS.getMatchedStylesForNode", { nodeId }).catch(() => ({ matchedCSSRules: [] })),
    cdp.sendCdp<{ outerHTML?: string }>(tabId, wc, "DOM.getOuterHTML", { nodeId }).catch(() => ({ outerHTML: "" })),
  ]);

  const computedStyle: Record<string, string> = {};
  for (const prop of computedRaw.computedStyle ?? []) {
    if (KEY_COMPUTED_PROPS.has(prop.name)) {
      computedStyle[prop.name] = prop.value;
    }
  }

  const matchedRules = (matchedRaw.matchedCSSRules ?? [])
    .slice(-14)
    .reverse()
    .map((entry) => ({
      selector: entry.rule?.selectorList?.text ?? "*",
      origin: entry.rule?.origin ?? "regular",
      properties: (entry.rule?.style?.cssProperties ?? [])
        .filter((p) => !p.disabled && p.name && p.value)
        .slice(0, 16)
        .map((p) => ({ name: p.name, value: p.value })),
    }))
    .filter((r) => r.properties.length > 0);

  const model = boxRaw.model;
  const boxModel = model
    ? {
        width: Math.round(model.width ?? domMeta.bounds.width),
        height: Math.round(model.height ?? domMeta.bounds.height),
        margin: formatQuadDelta(model.margin, model.border),
        border: formatQuadDelta(model.border, model.padding),
        padding: formatQuadDelta(model.padding, model.content),
      }
    : undefined;

  return {
    tabId,
    nodeId,
    backendNodeId,
    tagName: domMeta.tagName,
    selector: domMeta.selector,
    textExcerpt: redactText(domMeta.textExcerpt, 400),
    attributes: domMeta.attributes,
    bounds: domMeta.bounds,
    boxModel,
    computedStyle,
    matchedRules,
    accessible: domMeta.accessible,
    outerHtml: redactText(outerRaw.outerHTML ?? "", 4_000),
  };
}
