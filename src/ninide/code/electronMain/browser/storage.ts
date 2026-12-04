/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentHome } from "@ninide/storage";
import type { BrowserBookmark, BrowserHistoryEntry, BrowserSettings } from "./types";

const MAX_HISTORY_ENTRIES = 500;
const MAX_BOOKMARKS = 300;

export const DEFAULT_BROWSER_SETTINGS: BrowserSettings = {
  homepage: "about:blank",
  searchEngine: "duckduckgo",
  defaultProfile: "user",
  strictOriginPrompt: false,
  confirmDownloads: true,
  confirmUploads: true,
  confirmSensitiveForms: true,
  allowedOrigins: [],
  blockedOrigins: [],
};

interface BrowserDiskData {
  bookmarks: BrowserBookmark[];
  history: BrowserHistoryEntry[];
  settings: BrowserSettings;
}

export class BrowserStorage {
  private readonly dir: string;

  constructor(baseDir?: string) {
    this.dir = baseDir ?? join(agentHome(), "browser");
  }

  private ensureDir(): void {
    if (!existsSync(this.dir)) {
      mkdirSync(this.dir, { recursive: true });
    }
  }

  private readJson<T>(fileName: string, fallback: T): T {
    const full = join(this.dir, fileName);
    if (!existsSync(full)) return fallback;
    try {
      const raw = readFileSync(full, "utf8");
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(fileName: string, value: unknown): void {
    this.ensureDir();
    const full = join(this.dir, fileName);
    writeFileSync(full, JSON.stringify(value, null, 2), "utf8");
  }

  loadAll(): BrowserDiskData {
    const rawBookmarks = this.readJson<BrowserBookmark[]>("bookmarks.json", []);
    const rawHistory = this.readJson<BrowserHistoryEntry[]>("history.json", []);
    const rawSettings = this.readJson<Partial<BrowserSettings>>("settings.json", {});

    const bookmarks = Array.isArray(rawBookmarks)
      ? rawBookmarks.filter((b) => b && typeof b.url === "string").slice(0, MAX_BOOKMARKS)
      : [];
    const history = Array.isArray(rawHistory)
      ? rawHistory.filter((h) => h && typeof h.url === "string").slice(0, MAX_HISTORY_ENTRIES)
      : [];
    const settings: BrowserSettings = {
      ...DEFAULT_BROWSER_SETTINGS,
      ...(rawSettings && typeof rawSettings === "object" ? rawSettings : {}),
      allowedOrigins: Array.isArray(rawSettings?.allowedOrigins) ? rawSettings.allowedOrigins : [],
      blockedOrigins: Array.isArray(rawSettings?.blockedOrigins) ? rawSettings.blockedOrigins : [],
    };
    return { bookmarks, history, settings };
  }

  saveBookmarks(bookmarks: BrowserBookmark[]): void {
    this.writeJson("bookmarks.json", bookmarks.slice(0, MAX_BOOKMARKS));
  }

  saveHistory(history: BrowserHistoryEntry[]): void {
    this.writeJson("history.json", history.slice(0, MAX_HISTORY_ENTRIES));
  }

  saveSettings(settings: BrowserSettings): void {
    this.writeJson("settings.json", settings);
  }
}
