/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFile } from "node:fs/promises";
import { resolveToolPath } from "../fs/paths";
import { registerGuardedTool } from "../toolSafety";
import { getBrowserSession } from "./session";

export function registerBrowserInspectTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "webDom",
    label: "Extract DOM & interactive elements",
    description: "Extract structured text and interactive elements (buttons, links, inputs, headings) from the active page.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "Optional container CSS selector (default 'body')" },
        sessionId: { type: "string", description: "Optional sessionId" },
      },
    },
    execute: async (_id, params) => {
      const session = getBrowserSession(params.sessionId);
      const sel = typeof params.selector === "string" && params.selector.trim() ? params.selector.trim() : "body";
      const snapshot = await session.page.evaluate((targetSel) => {
        const root = document.querySelector(targetSel) ?? document.body;
        const interactive = Array.from(root.querySelectorAll("a,button,input,select,textarea,[role='button']"))
          .slice(0, 80)
          .map((el) => ({
            tag: el.tagName.toLowerCase(),
            id: el.id || undefined,
            role: el.getAttribute("role") || undefined,
            text: (el.textContent || "").trim().slice(0, 80),
            ariaLabel: el.getAttribute("aria-label") || undefined,
          }));
        return {
          title: document.title,
          url: location.href,
          text: (root.textContent || "").replace(/\s+/g, " ").trim().slice(0, 6000),
          interactive,
        };
      }, sel);
      return {
        content: [{ type: "text", text: JSON.stringify(snapshot, null, 2) }],
        details: { ok: true, id: session.id, url: snapshot.url },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "webConsole",
    label: "Read browser console errors",
    description: "Inspect console errors, warnings, and uncaught page errors recorded by the browser session.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        sessionId: { type: "string", description: "Optional sessionId" },
      },
    },
    execute: async (_id, params) => {
      const session = getBrowserSession(params.sessionId);
      return {
        content: [
          {
            type: "text",
            text: session.consoleErrors.length
              ? JSON.stringify(session.consoleErrors, null, 2)
              : "0 console errors or warnings captured.",
          },
        ],
        details: { ok: true, count: session.consoleErrors.length, errors: session.consoleErrors },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "webNet",
    label: "Inspect browser network",
    description: "List HTTP responses and failed network requests recorded on the active page.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        failuresOnly: { type: "boolean", description: "Return only failed or >=400 status requests (default false)" },
        sessionId: { type: "string", description: "Optional sessionId" },
      },
    },
    execute: async (_id, params) => {
      const session = getBrowserSession(params.sessionId);
      const failuresOnly = Boolean(params.failuresOnly);
      const events = failuresOnly
        ? session.networkEvents.filter((e) => Boolean(e.failed) || (typeof e.status === "number" && e.status >= 400))
        : session.networkEvents;
      return {
        content: [{ type: "text", text: events.length ? JSON.stringify(events.slice(-80), null, 2) : "No matching network events." }],
        details: { ok: true, count: events.length },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "webCss",
    label: "Inspect computed CSS",
    description: "Read computed CSS properties and CSS custom properties on a target DOM element.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "Target CSS selector" },
        properties: { type: "array", items: { type: "string" }, description: "CSS property names to inspect" },
        sessionId: { type: "string", description: "Optional sessionId" },
      },
      required: ["selector"],
    },
    execute: async (_id, params) => {
      const session = getBrowserSession(params.sessionId);
      const selector = String(params.selector);
      const props = Array.isArray(params.properties) && params.properties.length > 0
        ? params.properties.map(String)
        : ["display", "color", "backgroundColor", "fontFamily", "fontSize", "padding", "borderRadius", "borderColor"];
      const res = await session.page.evaluate(({ sel, list }) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const cs = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const values: Record<string, string> = {};
        for (const key of list) {
          values[key] = cs.getPropertyValue(key) || (cs as unknown as Record<string, string>)[key] || "";
        }
        return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, values };
      }, { sel: selector, list: props });
      if (!res) throw new Error(`Element not found: ${selector}`);
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
        details: { ok: true, ...res },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "webA11y",
    label: "Audit page accessibility",
    description: "Audit images missing alt text, unlabeled buttons/inputs, document lang/title, and heading order.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        sessionId: { type: "string", description: "Optional sessionId" },
      },
    },
    execute: async (_id, params) => {
      const session = getBrowserSession(params.sessionId);
      const report = await session.page.evaluate(() => {
        const missingAlt = Array.from(document.querySelectorAll("img"))
          .filter((img) => !img.hasAttribute("alt"))
          .map((img) => img.src || img.outerHTML.slice(0, 80));
        const unlabeledButtons = Array.from(document.querySelectorAll("button"))
          .filter((b) => !(b.textContent || "").trim() && !b.getAttribute("aria-label") && !b.getAttribute("title"))
          .length;
        const unlabeledInputs = Array.from(document.querySelectorAll("input,select,textarea"))
          .filter((i) => !i.getAttribute("aria-label") && !i.getAttribute("placeholder") && !i.id)
          .length;
        const headings = Array.from(document.querySelectorAll("h1,h2,h3,h4")).map((h) => h.tagName);
        return {
          hasTitle: Boolean(document.title.trim()),
          htmlLang: document.documentElement.lang || null,
          missingAltCount: missingAlt.length,
          unlabeledButtons,
          unlabeledInputs,
          headings: headings.slice(0, 30),
        };
      });
      return {
        content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
        details: { ok: true, ...report },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "webDiff",
    label: "Compare screenshots",
    description: "Compare two saved image files (or raw PNGs) and report exact byte/pixel similarity metrics.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        baselinePath: { type: "string", description: "Baseline screenshot file path" },
        currentPath: { type: "string", description: "Current screenshot file path" },
      },
      required: ["baselinePath", "currentPath"],
    },
    execute: async (_id, params) => {
      const leftPath = resolveToolPath(baseCwd, params.baselinePath);
      const rightPath = resolveToolPath(baseCwd, params.currentPath);
      const [leftBuf, rightBuf] = await Promise.all([readFile(leftPath), readFile(rightPath)]);
      const identical = Buffer.compare(leftBuf, rightBuf) === 0;
      const minLen = Math.min(leftBuf.length, rightBuf.length);
      const maxLen = Math.max(leftBuf.length, rightBuf.length, 1);
      let diffBytes = Math.abs(leftBuf.length - rightBuf.length);
      for (let i = 0; i < minLen; i += 1) {
        if (leftBuf[i] !== rightBuf[i]) diffBytes += 1;
      }
      const diffPct = Number(((diffBytes / maxLen) * 100).toFixed(3));
      return {
        content: [{ type: "text", text: JSON.stringify({ identical, diffPct, leftBytes: leftBuf.length, rightBytes: rightBuf.length }, null, 2) }],
        details: { ok: true, identical, diffPct },
      };
    },
  });
}
