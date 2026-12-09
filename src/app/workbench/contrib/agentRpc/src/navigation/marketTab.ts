/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type MarketTab = "experts" | "skills" | "connectors" | "plugins";

export const MARKET_TAB_STORAGE_KEY = "app.market.tab";

export const MARKET_TAB_EVENT = "app:market-tab";

export const MARKET_TABS = ["experts", "skills", "connectors", "plugins"] as const satisfies readonly MarketTab[];

export function isMarketTab(value: unknown): value is MarketTab {
  return typeof value === "string" && (MARKET_TABS as readonly string[]).includes(value);
}

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
     
    return null;
  }
}

export function readRequestedMarketTab(): MarketTab | null {
  const storage = safeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(MARKET_TAB_STORAGE_KEY);
    return isMarketTab(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function clearRequestedMarketTab(): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.removeItem(MARKET_TAB_STORAGE_KEY);
  } catch {
     
  }
}

export function requestMarketTab(tab: unknown): tab is MarketTab {
  if (!isMarketTab(tab)) return false;
  try {
    safeStorage()?.setItem(MARKET_TAB_STORAGE_KEY, tab);
  } catch {
     
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent<MarketTab>(MARKET_TAB_EVENT, { detail: tab }));
  }
  return true;
}

export function consumeRequestedMarketTab(): MarketTab | null {
  const tab = readRequestedMarketTab();
  if (tab) clearRequestedMarketTab();
  return tab;
}
