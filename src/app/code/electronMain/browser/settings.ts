/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentHome } from "@app/storage";

export type ExternalBrowserTarget = "default" | "chrome" | "edge" | "brave" | "chromium" | "custom";

export interface BrowserSettings {
  externalBrowser: ExternalBrowserTarget;
  externalBrowserPath: string;
}

export const DEFAULT_BROWSER_SETTINGS: BrowserSettings = {
  externalBrowser: "default",
  externalBrowserPath: "",
};

const VALID_TARGETS: ReadonlySet<string> = new Set(["default", "chrome", "edge", "brave", "chromium", "custom"]);

const BLOCKED_SCHEMES = new Set([
  "file:",
  "javascript:",
  "data:",
  "vbscript:",
  "electron:",
  "chrome:",
  "chrome-extension:",
  "chrome-search:",
  "devtools:",
  "view-source:",
  "filesystem:",
]);

export function normalizeBrowserSettings(raw: unknown): BrowserSettings {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const target = typeof input.externalBrowser === "string" && VALID_TARGETS.has(input.externalBrowser)
    ? (input.externalBrowser as ExternalBrowserTarget)
    : "default";
  return {
    externalBrowser: target,
    externalBrowserPath: typeof input.externalBrowserPath === "string" ? input.externalBrowserPath : "",
  };
}

export function browserSettingsPath(dir?: string): string {
  return join(dir ?? join(agentHome(), "browser"), "settings.json");
}

export function loadBrowserSettings(dir?: string): BrowserSettings {
  const full = browserSettingsPath(dir);
  if (!existsSync(full)) return { ...DEFAULT_BROWSER_SETTINGS };
  try {
    return normalizeBrowserSettings(JSON.parse(readFileSync(full, "utf8")));
  } catch {
    return { ...DEFAULT_BROWSER_SETTINGS };
  }
}

export function saveBrowserSettings(settings: BrowserSettings, dir?: string): BrowserSettings {
  const normalized = normalizeBrowserSettings(settings);
  const full = browserSettingsPath(dir);
  const parent = full.slice(0, full.length - "settings.json".length);
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true });
  writeFileSync(full, JSON.stringify(normalized, null, 2), "utf8");
  return normalized;
}

export function validateNavigationUrl(
  rawInput: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed || trimmed === "about:blank") {
    return { ok: true, url: "about:blank" };
  }

  let candidate = trimmed;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/.*|\?.*|#.*)?$/i.test(trimmed)) {
    candidate = `http://${trimmed}`;
  } else {
    const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/.exec(trimmed);
    if (schemeMatch) {
      const scheme = `${schemeMatch[1].toLowerCase()}:`;
      if (BLOCKED_SCHEMES.has(scheme)) {
        if (scheme === "file:" || scheme === "chrome-extension:" || scheme === "chrome:") {
          return {
            ok: false,
            error: `Blocked unsafe URL scheme: ${scheme}. Only http:// and https:// pages can be opened in the official browser.`,
          };
        }
        return { ok: false, error: `Blocked unsafe URL scheme: ${scheme}` };
      }
      if (scheme !== "http:" && scheme !== "https:") {
        return { ok: false, error: `Unsupported protocol: ${scheme}. Only http:// and https:// are permitted.` };
      }
    } else if (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
      candidate = `https://${trimmed}`;
    } else {
      candidate = `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: `Disallowed protocol: ${parsed.protocol}` };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: `Invalid URL: ${trimmed}` };
  }
}
