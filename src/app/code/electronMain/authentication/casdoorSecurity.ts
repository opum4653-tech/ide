/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, type BrowserWindow } from "electron";
import { casdoorAuth } from "./casdoorAuth";
import { workbenchScopeKey } from "./workbenchScope";
import type { CasdoorLifecycleEvent, CasdoorLifecycleKind } from "@app/authCasdoor";

export interface CasdoorSecurityDeps {
  getMainWindow: () => BrowserWindow | null;
  syncWorkbenchScope: (force?: boolean) => Promise<void>;
  bindCurrentSessionToTenant: () => void | Promise<void>;
}

export interface CasdoorSecurityController {
  casdoorScope: () => string;
  publishCasdoorStatus: () => void;
  processCasdoorProtocol: (url: string) => void;
  handleCasdoorProtocol: (url: string) => void;
   
  markInitialized: () => void;
   
  setLastScope: (scope: string) => void;
   
  getLastScope: () => string | undefined;

  appendLifecycle: <T>(task: () => Promise<T>) => Promise<T>;
   
  setStatusListener: () => void;
}

export function initCasdoorSecurity(deps: CasdoorSecurityDeps): CasdoorSecurityController {
  let casdoorInitialized = false;
  const pendingCasdoorUrls: string[] = [];
  let lastCasdoorScope: string | undefined;
  let lifecycleQueue: Promise<void> = Promise.resolve();

  function casdoorScope(): string {
    const status = casdoorAuth.status();
    return workbenchScopeKey({
      configured: status.config.configured,
      tenantId: status.tenantContext.activeTenantId,
      subject: status.identity?.subject,
    });
  }

  function publishCasdoorStatus(): void {
    const win = deps.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send("casdoor://auth", casdoorAuth.status());
    }
  }

  function processCasdoorProtocol(url: string): void {
    const normalizedUrl = url.replace(/^casdoor:/i, "casdoor:");
    if (!normalizedUrl.startsWith("casdoor://")) return;
    void casdoorAuth.handleCallback(normalizedUrl).then(() => {
      return deps.syncWorkbenchScope();
    }).then(() => {
      void deps.bindCurrentSessionToTenant();
      publishCasdoorStatus();
      const win = deps.getMainWindow();
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.focus();
      }
    }).catch((err: unknown) => {
      console.error("[casdoor] callback failed:", err);
      publishCasdoorStatus();
    });
  }

  function handleCasdoorProtocol(url: string): void {
    const normalizedUrl = url.trim();
    if (!normalizedUrl.toLowerCase().startsWith("casdoor://")) return;
    if (!casdoorInitialized) {
      if (pendingCasdoorUrls.length < 16) pendingCasdoorUrls.push(normalizedUrl);
      return;
    }
    processCasdoorProtocol(normalizedUrl);
  }

  function markInitialized(): void {
    casdoorInitialized = true;
    for (const url of pendingCasdoorUrls.splice(0)) processCasdoorProtocol(url);
  }

  function setLastScope(scope: string): void {
    lastCasdoorScope = scope;
  }

  function getLastScope(): string | undefined {
    return lastCasdoorScope;
  }

  function appendLifecycle<T>(task: () => Promise<T>): Promise<T> {
    const next = lifecycleQueue.then(() => task().catch((error) => {
      console.error("[app-pi] failed to publish Casdoor lifecycle event:", error);
    }));
    lifecycleQueue = next.then(() => undefined);
    return next as Promise<T>;
  }

  function setStatusListener(): void {
    casdoorAuth.setStatusListener((kind: CasdoorLifecycleKind) => {
      publishCasdoorStatus();
      void appendLifecycle(async () => {
        const previousScope = lastCasdoorScope ?? casdoorScope();
        await deps.syncWorkbenchScope(kind === "session-invalidated" || kind === "config-change");
        const status = casdoorAuth.status();
        const scope = casdoorScope();
        const event: CasdoorLifecycleEvent = {
          kind,
          at: new Date().toISOString(),
          status: status.status,
          scope,
          previousScope,
          scopeChanged: previousScope !== scope,
          ...(status.tenantContext.activeTenantId ? { tenantId: status.tenantContext.activeTenantId } : {}),
        };
        lastCasdoorScope = scope;
        setLastScope(scope);
        const win = deps.getMainWindow();
        if (win && !win.isDestroyed()) win.webContents.send("casdoor://lifecycle", event);
      });
    });
  }

  if (process.platform === "darwin") {
    app.on("open-url", (event, url) => {
      event.preventDefault();
      handleCasdoorProtocol(url);
    });
  }

  return {
    casdoorScope,
    publishCasdoorStatus,
    processCasdoorProtocol,
    handleCasdoorProtocol,
    markInitialized,
    setLastScope,
    getLastScope,
    appendLifecycle,
    setStatusListener,
  };
}
