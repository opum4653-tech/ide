/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { resolveToolPath } from "../fs/paths";
import { registerGuardedTool } from "../toolSafety";
import { getBrowserSession, openBrowserSession } from "./session";

export function registerBrowserInteractTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "webOpen",
    label: "Open browser page",
    description: "Launch a Playwright Chromium session and navigate to an http/https/file URL cleanly.",
    access: "exec",
    timeoutMs: 45_000,
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target URL to open" },
        sessionId: { type: "string", description: "Optional existing browser sessionId to navigate" },
        headless: { type: "boolean", description: "Headless mode (default true)" },
        width: { type: "number", description: "Viewport width (default 1280)" },
        height: { type: "number", description: "Viewport height (default 800)" },
      },
      required: ["url"],
    },
    execute: async (_id, params) => {
      const url = String(params.url ?? "").trim();
      if (typeof params.sessionId === "string" && params.sessionId.trim()) {
        const session = getBrowserSession(params.sessionId);
        await session.page.goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 });
        return {
          content: [{ type: "text", text: `Navigated ${session.id} -> ${session.page.url()} (${await session.page.title()})` }],
          details: { ok: true, id: session.id, url: session.page.url() },
        };
      }
      const entry = await openBrowserSession(baseCwd, url, {
        headless: params.headless === undefined ? true : Boolean(params.headless),
        width: typeof params.width === "number" ? params.width : undefined,
        height: typeof params.height === "number" ? params.height : undefined,
      });
      return {
        content: [{ type: "text", text: `Opened ${entry.id} at ${entry.page.url()} (title="${await entry.page.title()}")` }],
        details: { ok: true, id: entry.id, url: entry.page.url() },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "webClick",
    label: "Click page element",
    description: "Click a visible DOM element matching a CSS selector or Playwright locator.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "Playwright/CSS selector" },
        sessionId: { type: "string", description: "Optional sessionId (defaults to latest)" },
      },
      required: ["selector"],
    },
    execute: async (_id, params) => {
      const session = getBrowserSession(params.sessionId);
      const selector = String(params.selector);
      await session.page.locator(selector).first().click({ timeout: 10_000 });
      return {
        content: [{ type: "text", text: `Clicked '${selector}' on ${session.page.url()}` }],
        details: { ok: true, id: session.id, selector },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "webType",
    label: "Type input & press key",
    description: "Fill an input/textarea matching a selector and optionally press Enter or Tab.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "Input CSS selector" },
        text: { type: "string", description: "Text value to fill" },
        pressKey: { type: "string", description: "Optional key to press after fill e.g. Enter" },
        sessionId: { type: "string", description: "Optional sessionId" },
      },
      required: ["selector", "text"],
    },
    execute: async (_id, params) => {
      const session = getBrowserSession(params.sessionId);
      const selector = String(params.selector);
      const text = String(params.text ?? "");
      const loc = session.page.locator(selector).first();
      await loc.fill(text, { timeout: 10_000 });
      if (typeof params.pressKey === "string" && params.pressKey.trim()) {
        await loc.press(params.pressKey.trim());
      }
      return {
        content: [{ type: "text", text: `Typed into '${selector}'` }],
        details: { ok: true, id: session.id, selector },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "webWait",
    label: "Scroll & wait",
    description: "Scroll the page and/or wait for a selector to appear cleanly.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "Optional selector to wait for" },
        scrollY: { type: "number", description: "Optional vertical scroll delta or target position" },
        timeoutMs: { type: "number", description: "Wait timeout in ms (default 10000)" },
        sessionId: { type: "string", description: "Optional sessionId" },
      },
    },
    execute: async (_id, params) => {
      const session = getBrowserSession(params.sessionId);
      if (typeof params.scrollY === "number") {
        await session.page.evaluate((y) => window.scrollBy(0, y), params.scrollY);
      }
      if (typeof params.selector === "string" && params.selector.trim()) {
        await session.page.locator(params.selector.trim()).first().waitFor({
          state: "visible",
          timeout: Number(params.timeoutMs ?? 10_000),
        });
      }
      return {
        content: [{ type: "text", text: `Completed scroll/wait on ${session.page.url()}` }],
        details: { ok: true, id: session.id },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "webShot",
    label: "Capture page screenshot",
    description: "Capture a PNG screenshot of the browser viewport or full page to disk.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        outputPath: { type: "string", description: "Output PNG path (defaults to .ninideTrash/shot.png)" },
        fullPage: { type: "boolean", description: "Capture full scrollable page (default false)" },
        selector: { type: "string", description: "Optional element selector to crop screenshot to" },
        sessionId: { type: "string", description: "Optional sessionId" },
      },
      required: ["outputPath"],
    },
    execute: async (_id, params) => {
      const session = getBrowserSession(params.sessionId);
      const outPath = resolveToolPath(baseCwd, params.outputPath);
      await mkdir(dirname(outPath), { recursive: true });
      if (typeof params.selector === "string" && params.selector.trim()) {
        await session.page.locator(params.selector.trim()).first().screenshot({ path: outPath });
      } else {
        await session.page.screenshot({ path: outPath, fullPage: Boolean(params.fullPage) });
      }
      return {
        content: [{ type: "text", text: `Saved screenshot to ${outPath}` }],
        details: { ok: true, id: session.id, path: outPath },
      };
    },
  });
}
