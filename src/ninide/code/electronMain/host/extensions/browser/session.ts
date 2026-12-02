/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Browser, BrowserContext, Page } from "playwright";

export interface BrowserSessionEntry {
  id: string;
  browser: Browser;
  context: BrowserContext;
  page: Page;
  consoleErrors: Array<{ type: string; text: string; at: string }>;
  networkEvents: Array<{ url: string; method: string; status?: number; failed?: string; at: string }>;
}

const browserSessions = new Map<string, BrowserSessionEntry>();
let seq = 0;

interface PlaywrightChromium {
  executablePath: () => string;
  launch: (opts: Record<string, unknown>) => Promise<Browser>;
}

function loadPlaywright(baseCwd: string): { chromium: PlaywrightChromium } {
  for (const anchor of [join(baseCwd, "package.json"), join(process.cwd(), "package.json")]) {
    try {
      const req = createRequire(anchor);
      const pw = req("playwright") as { chromium?: PlaywrightChromium };
      if (pw?.chromium?.launch) return { chromium: pw.chromium };
    } catch {
      // Try next anchor
    }
  }
  throw new Error("Playwright is not installed in this runtime environment.");
}

async function launchAvailableChromium(chromium: PlaywrightChromium, headless: boolean): Promise<Browser> {
  const defaultExe = chromium.executablePath();
  if (defaultExe && existsSync(defaultExe)) {
    return chromium.launch({ headless });
  }
  const attempts: Array<Record<string, unknown>> = [
    { headless, channel: "chrome" },
    { headless, channel: "msedge" },
  ];
  const systemPaths =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        ]
      : [
          "/usr/bin/google-chrome",
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        ];
  for (const exe of systemPaths) {
    if (existsSync(exe)) attempts.push({ headless, executablePath: exe });
  }

  let lastErr: unknown;
  for (const opts of attempts) {
    try {
      return await chromium.launch(opts);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("No Chromium/Chrome/Edge browser executable found for Playwright.");
}

export async function openBrowserSession(
  baseCwd: string,
  url: string,
  opts: { headless?: boolean; width?: number; height?: number } = {},
): Promise<BrowserSessionEntry> {
  const pw = loadPlaywright(baseCwd);
  const browser = await launchAvailableChromium(pw.chromium, opts.headless !== false);
  const context = await browser.newContext({
    viewport: { width: opts.width ?? 1280, height: opts.height ?? 800 },
  });
  const page = await context.newPage();

  seq += 1;
  const id = `web-${seq}-${Date.now().toString(36)}`;
  const entry: BrowserSessionEntry = {
    id,
    browser,
    context,
    page,
    consoleErrors: [],
    networkEvents: [],
  };

  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      entry.consoleErrors.push({ type: msg.type(), text: msg.text(), at: new Date().toISOString() });
      if (entry.consoleErrors.length > 200) entry.consoleErrors.shift();
    }
  });
  page.on("pageerror", (err) => {
    entry.consoleErrors.push({ type: "pageerror", text: err.message, at: new Date().toISOString() });
    if (entry.consoleErrors.length > 200) entry.consoleErrors.shift();
  });
  page.on("response", (res) => {
    entry.networkEvents.push({
      url: res.url(),
      method: res.request().method(),
      status: res.status(),
      at: new Date().toISOString(),
    });
    if (entry.networkEvents.length > 300) entry.networkEvents.shift();
  });
  page.on("requestfailed", (req) => {
    entry.networkEvents.push({
      url: req.url(),
      method: req.method(),
      failed: req.failure()?.errorText || "failed",
      at: new Date().toISOString(),
    });
    if (entry.networkEvents.length > 300) entry.networkEvents.shift();
  });

  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 });
  browserSessions.set(id, entry);
  return entry;
}

export function getBrowserSession(id?: unknown): BrowserSessionEntry {
  const key = typeof id === "string" && id.trim() ? id.trim() : [...browserSessions.keys()].pop();
  if (!key) throw new Error("No active browser session. Call webOpen first.");
  const entry = browserSessions.get(key);
  if (!entry) throw new Error(`Browser session not found: ${key}`);
  return entry;
}

export async function disposeAllBrowserSessions(): Promise<void> {
  const all = [...browserSessions.values()];
  browserSessions.clear();
  await Promise.all(
    all.map(async (s) => {
      try {
        await s.browser.close();
      } catch {
        // Ignore close failure
      }
    }),
  );
}
