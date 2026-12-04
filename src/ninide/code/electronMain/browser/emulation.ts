/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebContents } from "electron";
import type { BrowserCdpBridge } from "./cdp";
import type {
  BrowserColorScheme,
  BrowserEmulationState,
  BrowserNetworkConditionPreset,
} from "./types";

export const DEFAULT_EMULATION_STATE: BrowserEmulationState = {
  preset: "desktop",
  width: 0,
  height: 0,
  deviceScaleFactor: 1,
  mobile: false,
  hasTouch: false,
  colorScheme: "auto",
  networkPreset: "online",
};

export interface BrowserDevicePresetSpec {
  preset: string;
  label: string;
  width: number;
  height: number;
  deviceScaleFactor: number;
  mobile: boolean;
  hasTouch: boolean;
  userAgent?: string;
}

export const BROWSER_DEVICE_PRESETS: Readonly<Record<string, BrowserDevicePresetSpec>> = {
  desktop: {
    preset: "desktop",
    label: "Responsive (Auto)",
    width: 0,
    height: 0,
    deviceScaleFactor: 1,
    mobile: false,
    hasTouch: false,
  },
  laptop: {
    preset: "laptop",
    label: "Laptop 1280x800",
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
    hasTouch: false,
  },
  tablet: {
    preset: "tablet",
    label: "Tablet 768x1024",
    width: 768,
    height: 1024,
    deviceScaleFactor: 2,
    mobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  },
  mobile: {
    preset: "mobile",
    label: "Mobile 390x844",
    width: 390,
    height: 844,
    deviceScaleFactor: 3,
    mobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  },
};

export interface CdpNetworkConditions {
  offline: boolean;
  latency: number;
  downloadThroughput: number;
  uploadThroughput: number;
}

export function resolveCdpNetworkConditions(state: BrowserEmulationState): CdpNetworkConditions {
  switch (state.networkPreset) {
    case "offline":
      return { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 };
    case "slow3g":
      return {
        offline: false,
        latency: 400,
        downloadThroughput: Math.round((400 * 1024) / 8),
        uploadThroughput: Math.round((400 * 1024) / 8),
      };
    case "fast3g":
      return {
        offline: false,
        latency: 150,
        downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8),
        uploadThroughput: Math.round((750 * 1024) / 8),
      };
    case "custom": {
      const latency = Math.max(0, Math.min(30_000, Math.round(state.latencyMs ?? 0)));
      const dl = typeof state.downloadKbps === "number" && state.downloadKbps >= 0
        ? Math.round((state.downloadKbps * 1024) / 8)
        : -1;
      const ul = typeof state.uploadKbps === "number" && state.uploadKbps >= 0
        ? Math.round((state.uploadKbps * 1024) / 8)
        : -1;
      return { offline: false, latency, downloadThroughput: dl, uploadThroughput: ul };
    }
    case "online":
    default:
      return { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
  }
}

export type BrowserEmulationPatch = Partial<BrowserEmulationState> & {
  rotate?: boolean;
  reset?: boolean;
};

export function normalizeEmulationPatch(
  current: BrowserEmulationState | undefined,
  patch: BrowserEmulationPatch,
): BrowserEmulationState {
  if (patch.reset) {
    return { ...DEFAULT_EMULATION_STATE };
  }
  const base: BrowserEmulationState = { ...(current ?? DEFAULT_EMULATION_STATE) };
  let next: BrowserEmulationState = { ...base };

  if (typeof patch.preset === "string" && BROWSER_DEVICE_PRESETS[patch.preset]) {
    const spec = BROWSER_DEVICE_PRESETS[patch.preset];
    next = {
      ...next,
      preset: spec.preset,
      width: spec.width,
      height: spec.height,
      deviceScaleFactor: spec.deviceScaleFactor,
      mobile: spec.mobile,
      hasTouch: spec.hasTouch,
      userAgent: spec.userAgent,
    };
  }

  if (patch.rotate && next.width > 0 && next.height > 0) {
    const oldW = next.width;
    next.width = next.height;
    next.height = oldW;
    next.preset = "custom";
  }

  if (typeof patch.width === "number" || typeof patch.height === "number") {
    const w = typeof patch.width === "number" ? Math.max(0, Math.min(3840, Math.round(patch.width))) : next.width;
    const h = typeof patch.height === "number" ? Math.max(0, Math.min(3840, Math.round(patch.height))) : next.height;
    next.width = w;
    next.height = h;
    if (!patch.preset) {
      next.preset = w === 0 || h === 0 ? "desktop" : "custom";
    }
  }

  if (typeof patch.deviceScaleFactor === "number") {
    next.deviceScaleFactor = Math.max(0.5, Math.min(4, Number(patch.deviceScaleFactor.toFixed(2))));
  }
  if (typeof patch.mobile === "boolean") {
    next.mobile = patch.mobile;
  }
  if (typeof patch.hasTouch === "boolean") {
    next.hasTouch = patch.hasTouch;
  }
  if (patch.colorScheme === "auto" || patch.colorScheme === "light" || patch.colorScheme === "dark") {
    next.colorScheme = patch.colorScheme as BrowserColorScheme;
  }
  if (
    patch.networkPreset === "online" ||
    patch.networkPreset === "fast3g" ||
    patch.networkPreset === "slow3g" ||
    patch.networkPreset === "offline" ||
    patch.networkPreset === "custom"
  ) {
    next.networkPreset = patch.networkPreset as BrowserNetworkConditionPreset;
  }
  if (typeof patch.latencyMs === "number") {
    next.latencyMs = Math.max(0, Math.min(30_000, Math.round(patch.latencyMs)));
  }
  if (typeof patch.downloadKbps === "number") {
    next.downloadKbps = Math.max(-1, Math.round(patch.downloadKbps));
  }
  if (typeof patch.uploadKbps === "number") {
    next.uploadKbps = Math.max(-1, Math.round(patch.uploadKbps));
  }
  if (patch.userAgent !== undefined) {
    next.userAgent = String(patch.userAgent).trim() || undefined;
  }

  return next;
}

export async function applyTabEmulation(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  next: BrowserEmulationState,
): Promise<BrowserEmulationState> {
  await cdp.attach(tabId, wc);

  if (next.width > 0 && next.height > 0) {
    await cdp.sendCdp(tabId, wc, "Emulation.setDeviceMetricsOverride", {
      width: next.width,
      height: next.height,
      deviceScaleFactor: next.deviceScaleFactor,
      mobile: next.mobile,
      fitWindow: true,
    });
  } else {
    await cdp.sendCdp(tabId, wc, "Emulation.clearDeviceMetricsOverride").catch(() => {});
  }

  await cdp
    .sendCdp(tabId, wc, "Emulation.setTouchEmulationEnabled", {
      enabled: next.hasTouch,
      maxTouchPoints: next.hasTouch ? 5 : 0,
    })
    .catch(() => {});

  await cdp
    .sendCdp(tabId, wc, "Emulation.setEmulatedMedia", {
      media: "screen",
      features: next.colorScheme === "auto" ? [] : [{ name: "prefers-color-scheme", value: next.colorScheme }],
    })
    .catch(() => {});

  const defaultUa = wc.session.getUserAgent();
  await cdp
    .sendCdp(tabId, wc, "Emulation.setUserAgentOverride", {
      userAgent: next.userAgent || defaultUa,
    })
    .catch(() => {});

  const net = resolveCdpNetworkConditions(next);
  await cdp.sendCdp(tabId, wc, "Network.emulateNetworkConditions", net as unknown as Record<string, unknown>);

  return next;
}
