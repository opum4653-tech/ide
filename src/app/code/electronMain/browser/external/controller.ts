/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentHome } from "@app/storage";
import { DEFAULT_BROWSER_SETTINGS, type BrowserSettings } from "../settings";
import { runBrowserAction } from "./actions";
import { BrowserBridgeServer } from "./bridgeServer";
import { loadBridgeConfig } from "./bridgeStore";
import { materializeExtensionDir } from "./extensionDir";
import { launchExtensionsPage, resolveBrowserExecutable, revealExtensionFolder } from "./launcher";
import { BrowserSession } from "./session";
import type { BridgeConfig, BridgeStatus } from "./types";

export interface ExternalBrowserControllerDeps {
  getSettings?: () => BrowserSettings;
}

/**
 * Owns the external-browser backend: a Playwright-driven real Chromium/Chrome/Edge window
 * (no extension required) plus the optional local WebSocket bridge for the bundled
 * NinIDE Browser Bridge extension.
 */
export class ExternalBrowserController {
  private readonly session: BrowserSession;
  private server: BrowserBridgeServer | null = null;
  private config: BridgeConfig | null = null;
  private extensionDir: string | null = null;
  private startPromise: Promise<void> | null = null;
  private startupError: string | undefined;

  constructor(private readonly deps: ExternalBrowserControllerDeps = {}) {
    this.session = new BrowserSession({ getSettings: () => this.settings() });
  }

  private settings(): BrowserSettings {
    return this.deps.getSettings?.() ?? { ...DEFAULT_BROWSER_SETTINGS };
  }

  private async ensureStarted(): Promise<void> {
    if (this.server && this.config && this.extensionDir) return;
    if (this.startPromise) return this.startPromise;
    this.startPromise = (async () => {
      const config = loadBridgeConfig();
      const server = new BrowserBridgeServer({ port: config.port, token: config.token });
      await server.start();
      this.config = config;
      this.server = server;
      this.startupError = undefined;
      try {
        this.extensionDir = materializeExtensionDir();
      } catch (error) {
        // Keep the bridge running; extension setup will report the exact folder error.
        this.extensionDir = "";
        this.startupError = error instanceof Error ? error.message : String(error);
      }
    })().catch((error) => {
      this.startupError = error instanceof Error ? error.message : String(error);
      this.startPromise = null;
      throw error;
    });
    return this.startPromise;
  }

  private async ensureOptionalInfrastructure(): Promise<void> {
    try {
      await this.ensureStarted();
    } catch {
      // The bridge is optional. Playwright actions must still work if it cannot start.
    }
  }

  async getStatus(): Promise<BridgeStatus> {
    let error: string | undefined;
    try {
      await this.ensureStarted();
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    }
    const settings = this.settings();
    const config = this.config ?? loadBridgeConfig();
    const executable = resolveBrowserExecutable(settings.externalBrowser, settings.externalBrowserPath) ?? undefined;
    const engine = this.session.getStatus();
    const lastError = error ?? this.startupError ?? this.server?.lastError ?? engine.lastError;
    return {
      running: engine.running,
      connected: engine.connected,
      port: this.server?.port ?? config.port,
      token: config.token,
      extensionPath: this.extensionDir ?? "",
      browserTarget: settings.externalBrowser,
      engine: "playwright",
      bridgeConnected: Boolean(this.server?.isConnected()),
      ...(executable ? { browserExecutable: executable } : {}),
      ...(engine.connectedAt ? { connectedAt: engine.connectedAt } : {}),
      ...(lastError ? { lastError } : {}),
    };
  }

  async openUrl(rawUrl: string): Promise<{ ok: boolean; url: string; engine: string }> {
    await this.ensureOptionalInfrastructure();
    return this.session.openUrl(rawUrl);
  }

  async openExtensionSetup(): Promise<{ extensionPath: string; extensionsUrl: string; browser: string }> {
    await this.ensureStarted();
    if (!this.extensionDir) {
      throw new Error(
        this.startupError ||
          "The bundled NinIDE Browser Bridge extension folder was not found. Reinstall NinIDE or copy resources/extensions/ninide-browser-bridge manually.",
      );
    }
    await revealExtensionFolder(this.extensionDir);
    const settings = this.settings();
    const page = await launchExtensionsPage(settings.externalBrowser, settings.externalBrowserPath);
    return {
      extensionPath: this.extensionDir,
      extensionsUrl: page.url,
      browser: page.executable ?? page.url,
    };
  }

  async dispatch(action: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    await this.ensureOptionalInfrastructure();
    switch (action) {
      case "status":
        return (await this.getStatus()) as unknown as Record<string, unknown>;
      case "open": {
        const raw = typeof params.url === "string" ? params.url : "";
        if (!raw) throw new Error("'url' is required for browser_open.");
        return { ...(await this.openUrl(raw)) };
      }
      case "screenshot": {
        const shot = await runBrowserAction(this.session, action, params);
        const base64Png = typeof shot.base64Png === "string" ? shot.base64Png : "";
        if (!base64Png) throw new Error("The browser returned an empty screenshot.");
        const dir = join(agentHome(), "browser", "external-shots");
        mkdirSync(dir, { recursive: true });
        const savedPath = join(dir, `external-${Date.now()}-${randomUUID().slice(0, 6)}.png`);
        writeFileSync(savedPath, Buffer.from(base64Png, "base64"));
        return {
          ...shot,
          savedPath,
          base64Png,
        };
      }
      default:
        return runBrowserAction(this.session, action, params);
    }
  }
}
