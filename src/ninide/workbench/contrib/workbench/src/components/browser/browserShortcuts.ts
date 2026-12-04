/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { KeyboardEvent, RefObject } from "react";
import { browserRpc, type BrowserProfileKind, type BrowserTabState } from "../../controller/browserController";

export function handleBrowserShortcutKeyDown(
  e: KeyboardEvent<HTMLDivElement>,
  deps: {
    activeTab: BrowserTabState | null;
    defaultProfile?: BrowserProfileKind;
    addressInputRef: RefObject<HTMLInputElement>;
    findInputRef: RefObject<HTMLInputElement>;
    onOpenFind: () => void;
    onNewTab: (profile: BrowserProfileKind) => void;
    onToggleEmulation: () => void;
  },
): void {
  const { activeTab } = deps;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === "l") {
    e.preventDefault();
    deps.addressInputRef.current?.focus();
    deps.addressInputRef.current?.select();
  } else if (mod && key === "f" && activeTab) {
    e.preventDefault();
    deps.onOpenFind();
    requestAnimationFrame(() => {
      deps.findInputRef.current?.focus();
      deps.findInputRef.current?.select();
    });
  } else if (((mod && key === "r") || e.key === "F5") && activeTab) {
    e.preventDefault();
    void browserRpc.reload(activeTab.tabId, e.shiftKey);
  } else if (mod && key === "t") {
    e.preventDefault();
    deps.onNewTab(deps.defaultProfile ?? "user");
  } else if (mod && key === "w" && activeTab) {
    e.preventDefault();
    void browserRpc.closeTab(activeTab.tabId);
  } else if (e.altKey && e.key === "ArrowLeft" && activeTab?.canGoBack) {
    e.preventDefault();
    void browserRpc.goBack(activeTab.tabId);
  } else if (e.altKey && e.key === "ArrowRight" && activeTab?.canGoForward) {
    e.preventDefault();
    void browserRpc.goForward(activeTab.tabId);
  } else if (mod && (key === "=" || key === "+") && activeTab) {
    e.preventDefault();
    void browserRpc.setZoom(Math.min(2.5, (activeTab.zoomFactor ?? 1) + 0.1), activeTab.tabId);
  } else if (mod && key === "-" && activeTab) {
    e.preventDefault();
    void browserRpc.setZoom(Math.max(0.5, (activeTab.zoomFactor ?? 1) - 0.1), activeTab.tabId);
  } else if (mod && key === "0" && activeTab) {
    e.preventDefault();
    void browserRpc.setZoom(1, activeTab.tabId);
  } else if ((e.key === "F12" || (mod && e.shiftKey && key === "i")) && activeTab) {
    e.preventDefault();
    void browserRpc.toggleDevTools(activeTab.tabId);
  } else if (mod && e.shiftKey && key === "c" && activeTab) {
    e.preventDefault();
    void browserRpc.setInspectMode(undefined, activeTab.tabId);
  } else if (mod && e.shiftKey && key === "m" && activeTab) {
    e.preventDefault();
    deps.onToggleEmulation();
  }
}
