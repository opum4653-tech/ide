/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { LRUCache } from "lru-cache";
import { getMainPlatformHandlers, openExternalUrlViaBridge } from "../../agent/workerBridge";
import type { ExternalBrowserTarget } from "../settings";

const executableCache = new LRUCache<string, { value: string | null }>({
  max: 16,
  ttl: 60_000,
});

function getElectronShell(): { openExternal: (url: string) => Promise<void>; openPath: (path: string) => Promise<string> } | null {
  try {
    const req = createRequire(import.meta.url);
    const mod = req("electron") as { shell?: { openExternal?: (url: string) => Promise<void>; openPath?: (path: string) => Promise<string> } };
    if (mod?.shell?.openExternal && mod.shell.openPath) {
      return mod.shell as { openExternal: (url: string) => Promise<void>; openPath: (path: string) => Promise<string> };
    }
  } catch {
    // Non-Electron runtime or worker process
  }
  return null;
}

function parseHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(String(raw ?? "").trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

function openExternalWithOs(url: string): void {
  const parsed = parseHttpUrl(url);
  if (!parsed) {
    throw new Error("The external browser only opens http:// and https:// URLs.");
  }
  const safeUrl = parsed.toString();
  const shellApi = getElectronShell();
  if (shellApi) {
    void shellApi.openExternal(safeUrl).catch(() => undefined);
    return;
  }
  if (getMainPlatformHandlers().openExternal) {
    void openExternalUrlViaBridge(safeUrl).catch(() => undefined);
    return;
  }
  if (process.platform === "win32") {
    spawnDetached("rundll32.exe", ["url.dll,FileProtocolHandler", safeUrl]);
    return;
  }
  if (process.platform === "darwin") {
    spawnDetached("open", [safeUrl]);
    return;
  }
  spawnDetached("xdg-open", [safeUrl]);
}

function openPathWithOs(folder: string): void {
  const shellApi = getElectronShell();
  if (shellApi) {
    void shellApi.openPath(folder).catch(() => undefined);
    return;
  }
  if (process.platform === "win32") {
    spawnDetached("explorer.exe", [folder]);
    return;
  }
  if (process.platform === "darwin") {
    spawnDetached("open", [folder]);
    return;
  }
  spawnDetached("xdg-open", [folder]);
}

export function isHttpUrl(raw: string): boolean {
  return parseHttpUrl(raw) !== null;
}

function envPath(name: string): string {
  return process.env[name] ?? "";
}

function windowsCandidates(target: ExternalBrowserTarget): string[] {
  const pf = envPath("PROGRAMFILES") || "C:\\Program Files";
  const pf86 = envPath("PROGRAMFILES(X86)") || "C:\\Program Files (x86)";
  const local = envPath("LOCALAPPDATA");
  const list: string[] = [];
  const push = (rel: string) => {
    list.push(join(pf, rel), join(pf86, rel));
    if (local) list.push(join(local, rel));
  };
  if (target === "chrome") push("Google\\Chrome\\Application\\chrome.exe");
  else if (target === "edge") push("Microsoft\\Edge\\Application\\msedge.exe");
  else if (target === "brave") push("BraveSoftware\\Brave-Browser\\Application\\brave.exe");
  else if (target === "chromium") push("Chromium\\Application\\chrome.exe");
  return list;
}

function macCandidates(target: ExternalBrowserTarget): string[] {
  if (target === "chrome") return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  if (target === "edge") return ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"];
  if (target === "brave") return ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"];
  if (target === "chromium") return ["/Applications/Chromium.app/Contents/MacOS/Chromium"];
  return [];
}

function linuxCandidates(target: ExternalBrowserTarget): string[] {
  if (target === "chrome") return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"];
  if (target === "edge") return ["/usr/bin/microsoft-edge", "/usr/bin/microsoft-edge-stable"];
  if (target === "brave") return ["/usr/bin/brave-browser", "/usr/bin/brave"];
  if (target === "chromium") return ["/usr/bin/chromium", "/usr/bin/chromium-browser"];
  return [];
}

export function resolveBrowserExecutable(target: ExternalBrowserTarget, customPath = ""): string | null {
  if (target === "default") return null;
  const cacheKey = `${target}::${String(customPath ?? "").trim()}`;
  if (executableCache.has(cacheKey)) {
    return executableCache.get(cacheKey)?.value ?? null;
  }
  let resolved: string | null = null;
  if (target === "custom") {
    const custom = String(customPath ?? "").trim();
    resolved = custom && existsSync(custom) ? custom : null;
  } else {
    const candidates =
      process.platform === "win32"
        ? windowsCandidates(target)
        : process.platform === "darwin"
          ? macCandidates(target)
          : linuxCandidates(target);
    for (const candidate of candidates) {
      if (candidate && existsSync(candidate)) {
        resolved = candidate;
        break;
      }
    }
  }
  executableCache.set(cacheKey, { value: resolved });
  return resolved;
}

function spawnDetached(executable: string, args: string[]): void {
  const child = spawn(executable, args, { detached: true, stdio: "ignore" });
  child.on("error", () => undefined);
  child.unref();
}

export interface ExternalLaunchResult {
  ok: boolean;
  target: ExternalBrowserTarget;
  executable?: string;
  usedDefault?: boolean;
}

export async function launchExternalBrowser(
  url: string,
  target: ExternalBrowserTarget = "default",
  customPath = "",
): Promise<ExternalLaunchResult> {
  const clean = String(url ?? "").trim();
  if (!isHttpUrl(clean)) {
    throw new Error("The external browser only opens http:// and https:// URLs.");
  }
  if (target === "default") {
    openExternalWithOs(clean);
    return { ok: true, target, usedDefault: true };
  }
  const executable = resolveBrowserExecutable(target, customPath);
  if (!executable) {
    if (target === "custom") {
      throw new Error(`External browser path not found: ${customPath || "(empty)"}. Set a valid browser executable in Browser settings.`);
    }
    openExternalWithOs(clean);
    return { ok: true, target, usedDefault: true };
  }
  spawnDetached(executable, [clean]);
  return { ok: true, target, executable };
}

export async function launchExtensionsPage(
  target: ExternalBrowserTarget = "default",
  customPath = "",
): Promise<{ ok: boolean; executable?: string; url: string }> {
  const order: ExternalBrowserTarget[] =
    target === "chrome" || target === "edge" || target === "brave" || target === "chromium"
      ? [target]
      : ["chrome", "edge", "brave", "chromium"];
  for (const candidate of order) {
    const executable = resolveBrowserExecutable(candidate, candidate === "custom" ? customPath : "");
    if (!executable) continue;
    const url = candidate === "edge" ? "edge://extensions/" : "chrome://extensions/";
    spawnDetached(executable, [url]);
    return { ok: true, executable, url };
  }
  throw new Error(
    "No supported Chromium browser (Chrome, Edge, Brave, Chromium) was found. Pick your browser in Browser settings, or open the extensions page manually.",
  );
}

export async function revealExtensionFolder(folder: string): Promise<void> {
  openPathWithOs(folder);
}
