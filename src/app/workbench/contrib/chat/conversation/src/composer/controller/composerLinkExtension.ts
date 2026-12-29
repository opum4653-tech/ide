/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import Link from "@tiptap/extension-link";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { getFaviconUrl, getUrlHost } from "./linkUtils";

const faviconPluginKey = new PluginKey("composerLinkFavicon");
const failedFaviconOrigins = new Set<string>();

function createGlobeFallback(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", "wb-composer-link__fallback");
  svg.setAttribute("aria-hidden", "true");

  const circle = document.createElementNS(ns, "circle");
  circle.setAttribute("cx", "12");
  circle.setAttribute("cy", "12");
  circle.setAttribute("r", "10");
  svg.appendChild(circle);

  const hLine = document.createElementNS(ns, "path");
  hLine.setAttribute("d", "M2 12h20");
  svg.appendChild(hLine);

  const meridian = document.createElementNS(ns, "path");
  meridian.setAttribute("d", "M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z");
  svg.appendChild(meridian);

  return svg;
}

function createFaviconWidget(href: string): HTMLElement {
  const wrapper = document.createElement("span");
  wrapper.className = "wb-composer-link__icon";
  wrapper.setAttribute("contenteditable", "false");
  wrapper.setAttribute("data-favicon-href", href);

  const host = getUrlHost(href);
  const faviconUrl = getFaviconUrl(href);
  if (!host || !faviconUrl || failedFaviconOrigins.has(host)) {
    wrapper.appendChild(createGlobeFallback());
    return wrapper;
  }

  const img = document.createElement("img");
  img.className = "wb-composer-link__favicon";
  img.src = faviconUrl;
  img.alt = "";
  img.width = 14;
  img.height = 14;
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", () => {
    failedFaviconOrigins.add(host);
    wrapper.replaceChildren(createGlobeFallback());
  }, { once: true });
  wrapper.appendChild(img);
  return wrapper;
}

function buildFaviconDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  let prevHref: string | null = null;
  let prevEnd = -1;

  doc.descendants((node, pos) => {
    if (!node.isText) {
      prevHref = null;
      prevEnd = -1;
      return;
    }
    const linkMark = node.marks.find((m) => m.type.name === "link");
    const href = typeof linkMark?.attrs?.href === "string" ? linkMark.attrs.href : null;
    if (!href) {
      prevHref = null;
      prevEnd = -1;
      return;
    }
    if (href === prevHref && pos === prevEnd) {
      prevEnd = pos + node.nodeSize;
      return;
    }
    decorations.push(
      Decoration.widget(pos, () => createFaviconWidget(href), {
        side: -1,
        key: `fav:${pos}:${href}`,
      }),
    );
    prevHref = href;
    prevEnd = pos + node.nodeSize;
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Official `@tiptap/extension-link` configured for the chat composer:
 * - autolink + linkOnPaste + click handled by ComposerLinkPopover (never navigates Electron)
 * - inline website favicon decoration before each link with automatic Globe fallback
 */
export const ComposerLinkExtension = Link.extend({
  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];
    return [
      ...parentPlugins,
      new Plugin({
        key: faviconPluginKey,
        state: {
          init: (_config, state) => buildFaviconDecorations(state.doc),
          apply: (tr, old) => (tr.docChanged ? buildFaviconDecorations(tr.doc) : old),
        },
        props: {
          decorations(state) {
            return faviconPluginKey.getState(state) as DecorationSet | undefined;
          },
        },
      }),
    ];
  },
});

export function resetFailedFaviconCache(): void {
  failedFaviconOrigins.clear();
}
