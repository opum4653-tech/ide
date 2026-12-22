/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright";
import { agentHome } from "@app/storage";
import { validateNavigationUrl, type BrowserSettings } from "../settings";
import { resolveBrowserExecutable } from "./launcher";

export interface BrowserSessionOptions {
  getSettings: () => BrowserSettings;
  profileDir?: string;
  headless?: boolean;
}

export interface BrowserTabInfo {
  tabId: number;
  windowId: number;
  url: string;
  title: string;
  active: boolean;
  status: string;
}

export interface BrowserSessionStatus {
  running: boolean;
  connected: boolean;
  connectedAt?: string;
  browserLabel?: string;
  lastError?: string;
}

interface LaunchConfig {
  label: string;
  channel?: "chrome" | "msedge";
  executablePath?: string;
}

/**
 * Owns one persistent Playwright browser context and its open tabs. The browser is a real
 * Chromium/Chrome/Edge window driven through Playwright; no extension is required.
 */
export class BrowserSession {
  private context: BrowserContext | null = null;
  private launchPromise: Promise<BrowserContext> | null = null;
  private readonly tabs = new Map<number, Page>();
  private readonly pageIds = new WeakMap<Page, number>();
  private nextTabId = 1;
  private activeTabId: number | null = null;
  private label: string | undefined;
  private connectedAt: string | undefined;
  private lastError: string | undefined;

  constructor(private readonly options: BrowserSessionOptions) {}

  getStatus(): BrowserSessionStatus {
    return {
      running: Boolean(this.context),
      connected: Boolean(this.context),
      ...(this.connectedAt ? { connectedAt: this.connectedAt } : {}),
      ...(this.label ? { browserLabel: this.label } : {}),
      ...(this.lastError ? { lastError: this.lastError } : {}),
    };
  }

  getBrowserLabel(): string | undefined {
    return this.label;
  }

  private profileDir(): string {
    return this.options.profileDir ?? join(agentHome(), "browser", "profile");
  }

  private resolveLaunchConfig(settings: BrowserSettings): LaunchConfig {
    const target = settings.externalBrowser;
    const executable = resolveBrowserExecutable(target, settings.externalBrowserPath);
    if (target === "chrome" && executable) return { label: "Google Chrome", channel: "chrome" };
    if (target === "edge" && executable) return { label: "Microsoft Edge", channel: "msedge" };
    if (target === "brave" && executable) return { label: "Brave", executablePath: executable };
    if (target === "chromium" && executable) return { label: "Chromium", executablePath: executable };
    if (target === "custom") {
      if (!executable) {
        throw new Error(
          `External browser path not found: ${settings.externalBrowserPath || "(empty)"}. Set a valid browser executable in Browser settings.`,
        );
      }
      return { label: "Custom Chromium", executablePath: executable };
    }
    return { label: "Chromium (Playwright)" };
  }

  async ensureBrowser(): Promise<BrowserContext> {
    if (this.context) return this.context;
    if (this.launchPromise) return this.launchPromise;
    this.launchPromise = this.launch().catch((error) => {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.launchPromise = null;
      throw error instanceof Error ? error : new Error(String(error));
    });
    return this.launchPromise;
  }

  private async launch(): Promise<BrowserContext> {
    const pw = (await import("playwright")) as typeof import("playwright");
    const config = this.resolveLaunchConfig(this.options.getSettings());
    const profileDir = this.profileDir();
    mkdirSync(profileDir, { recursive: true });
    const launchOptions: Record<string, unknown> = {
      headless: this.options.headless === true,
      viewport: { width: 1280, height: 860 },
      acceptDownloads: true,
      args: ["--no-first-run", "--no-default-browser-check"],
    };
    if (config.channel) launchOptions.channel = config.channel;
    if (config.executablePath) launchOptions.executablePath = config.executablePath;
    const context = await pw.chromium.launchPersistentContext(profileDir, launchOptions as never);
    await this.attachContext(context, config.label);
    return context;
  }

  private async attachContext(context: BrowserContext, label: string): Promise<void> {
    this.context = context;
    this.label = label;
    this.lastError = undefined;
    this.connectedAt = new Date().toISOString();
    this.tabs.clear();
    this.activeTabId = null;
    context.on("page", (page) => {
      this.registerPage(page);
    });
    context.on("close", () => {
      if (this.context === context) {
        this.context = null;
        this.launchPromise = null;
        this.tabs.clear();
        this.activeTabId = null;
        this.connectedAt = undefined;
      }
    });
    const existing = context.pages();
    for (const page of existing) this.registerPage(page);
    if (this.tabs.size === 0) this.registerPage(await context.newPage());
  }

  private registerPage(page: Page): number {
    const existing = this.pageIds.get(page);
    if (existing !== undefined) return existing;
    const tabId = this.nextTabId++;
    this.pageIds.set(page, tabId);
    this.tabs.set(tabId, page);
    if (this.activeTabId === null) this.activeTabId = tabId;
    page.on("close", () => {
      if (this.pageIds.get(page) !== tabId) return;
      this.tabs.delete(tabId);
      if (this.activeTabId === tabId) {
        const remaining = [...this.tabs.keys()];
        this.activeTabId = remaining.length > 0 ? remaining[remaining.length - 1]! : null;
      }
    });
    return tabId;
  }

  private currentTabId(): number | null {
    if (this.activeTabId !== null && this.tabs.has(this.activeTabId)) return this.activeTabId;
    const first = this.tabs.keys().next();
    return first.done ? null : first.value;
  }

  async resolveTab(tabId?: number): Promise<{ id: number; page: Page }> {
    const context = await this.ensureBrowser();
    if (typeof tabId === "number") {
      const page = this.tabs.get(tabId);
      if (!page || page.isClosed()) throw new Error(`Tab ${tabId} was not found. Use browser_list_tabs.`);
      return { id: tabId, page };
    }
    let id = this.currentTabId();
    if (id === null) {
      const page = await context.newPage();
      id = this.registerPage(page);
    }
    const page = this.tabs.get(id);
    if (!page || page.isClosed()) throw new Error("No open browser tab is available. Use browser_open.");
    return { id, page };
  }

  setActiveTab(tabId: number): void {
    if (this.tabs.has(tabId)) this.activeTabId = tabId;
  }

  async tabInfo(tabId: number): Promise<BrowserTabInfo> {
    const page = this.tabs.get(tabId);
    if (!page) throw new Error(`Tab ${tabId} was not found. Use browser_list_tabs.`);
    const title = await page.title().catch(() => "");
    return {
      tabId,
      windowId: 0,
      url: page.url() || "",
      title,
      active: tabId === this.activeTabId,
      status: page.isClosed() ? "closed" : "complete",
    };
  }

  async listTabs(): Promise<BrowserTabInfo[]> {
    const result: BrowserTabInfo[] = [];
    for (const [tabId, page] of this.tabs) {
      if (page.isClosed()) continue;
      result.push(await this.tabInfo(tabId));
    }
    return result;
  }

  async activateTab(tabId?: number): Promise<BrowserTabInfo> {
    const resolved = await this.resolveTab(tabId);
    this.setActiveTab(resolved.id);
    await resolved.page.bringToFront().catch(() => undefined);
    return this.tabInfo(resolved.id);
  }

  async closeTab(tabId?: number): Promise<number> {
    const resolved = await this.resolveTab(tabId);
    const id = resolved.id;
    await resolved.page.close().catch(() => undefined);
    return id;
  }

  async openUrl(rawUrl: string): Promise<{ ok: boolean; url: string; engine: string }> {
    const valid = validateNavigationUrl(rawUrl);
    if (!valid.ok) throw new Error(valid.error);
    if (valid.url === "about:blank") throw new Error("Enter a web address to open in the browser.");
    const context = await this.ensureBrowser();
    const page = await context.newPage();
    const tabId = this.registerPage(page);
    this.setActiveTab(tabId);
    await page.goto(valid.url, { waitUntil: "domcontentloaded", timeout: 25_000 });
    await page.bringToFront().catch(() => undefined);
    return { ok: true, url: page.url() || valid.url, engine: "playwright" };
  }

  async dispose(): Promise<void> {
    const context = this.context;
    this.context = null;
    this.launchPromise = null;
    this.tabs.clear();
    this.activeTabId = null;
    this.connectedAt = undefined;
    if (context) await context.close().catch(() => undefined);
  }
}
