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

export { validateNavigationUrl } from "../../../platform/agent/common/validation";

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
