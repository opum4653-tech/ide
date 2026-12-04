/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ManagedBrowserTab } from "./tabRuntime";
import { isOriginAllowed, validateNavigationUrl } from "./security";
import type { BrowserConfirmationDecision, BrowserConfirmationRequest, BrowserSettings } from "./types";

export async function verifyAndLoadTabNavigation(params: {
  rawUrl: string;
  tab: ManagedBrowserTab;
  fromAgent: boolean;
  settings: BrowserSettings;
  sessionAllowedOrigins: Set<string>;
  requestConfirmation: (req: Omit<BrowserConfirmationRequest, "requestId">) => Promise<BrowserConfirmationDecision>;
  onPersistOrigin: (origin: string) => void;
  onBeforeAgentLoad?: (url: string) => void;
}): Promise<void> {
  const valid = validateNavigationUrl(params.rawUrl, params.settings.searchEngine);
  if (!valid.ok) throw new Error(valid.error);

  if (params.fromAgent) {
    params.onBeforeAgentLoad?.(valid.url);
  }

  const originCheck = isOriginAllowed(valid.url, params.settings, params.sessionAllowedOrigins);
  if (!originCheck.allowed) {
    throw new Error(`Origin ${originCheck.origin} is blocked by browser security policy.`);
  }
  if (params.fromAgent && originCheck.needsPrompt) {
    const res = await params.requestConfirmation({
      kind: "origin",
      title: "Allow Agent Navigation",
      message: `Allow agent to navigate to ${originCheck.origin}?`,
      origin: originCheck.origin,
      details: valid.url,
    });
    if (!res.approved) throw new Error(`User denied navigation to ${originCheck.origin}`);
    params.sessionAllowedOrigins.add(originCheck.origin);
    if (res.rememberOrigin) {
      params.onPersistOrigin(originCheck.origin);
    }
  }

  if (valid.url === "about:blank") {
    await params.tab.view.webContents.loadURL("about:blank");
    return;
  }
  await params.tab.view.webContents.loadURL(valid.url);
  if (params.fromAgent) {
    await new Promise((r) => setTimeout(r, 150));
  }
}

export async function captureTabBackdropDataUrl(tab: ManagedBrowserTab | null): Promise<string | undefined> {
  if (!tab || tab.view.webContents.isDestroyed()) return undefined;
  if (!tab.state.url || tab.state.url === "about:blank") return undefined;
  try {
    const image = await tab.view.webContents.capturePage();
    if (!image.isEmpty()) {
      const buf = image.toJPEG(85);
      return `data:image/jpeg;base64,${buf.toString("base64")}`;
    }
  } catch {
    // ignore capture failure on unloaded/closing view
  }
  return undefined;
}
