/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type DensityName = "compact" | "standard" | "relaxed";

const KEY = "ninide.density";

export const DENSITY_SCALE: Record<DensityName, number> = {
  compact: 0.9,
  standard: 1,
  relaxed: 1.1,
};

export const DENSITY_LABELS: Record<DensityName, string> = {
  compact: "Compact",
  standard: "Standard",
  relaxed: "Relaxed",
};

function isDensityName(value: unknown): value is DensityName {
  return value === "compact" || value === "standard" || value === "relaxed";
}

function load(): DensityName {
  try {
    const raw = window.localStorage.getItem(KEY);
    return isDensityName(raw) ? raw : "standard";
  } catch {
    return "standard";
  }
}

function applyDensity(name: DensityName): void {
  const scale = DENSITY_SCALE[name];
  document.documentElement.style.setProperty("--wb-rem-scale", String(scale));
  document.documentElement.dataset.density = name;
}

let current: DensityName = "standard";

export function initDensity(): void {
  if (typeof document === "undefined") return;
  current = load();
  applyDensity(current);
}

export function getDensity(): DensityName {
  return current;
}

export function setDensity(name: DensityName): void {
  if (!isDensityName(name)) return;
  current = name;
  try {
    window.localStorage.setItem(KEY, name);
  } catch {
     
  }
  applyDensity(current);
}

const REDUCE_KEY = "ninide.reduceMotion";

function applyReduceMotion(enabled: boolean): void {
  if (enabled) document.documentElement.setAttribute("data-reduce-motion", "true");
  else document.documentElement.removeAttribute("data-reduce-motion");
}

export function getReduceMotion(): boolean {
  try {
    return window.localStorage.getItem(REDUCE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setReduceMotion(enabled: boolean): void {
  try {
    window.localStorage.setItem(REDUCE_KEY, String(enabled));
  } catch {
     
  }
  applyReduceMotion(enabled);
}

export function initReduceMotion(): void {
  if (typeof document === "undefined") return;
  applyReduceMotion(getReduceMotion());
}

export function initDisplayPreferences(): void {
  initDensity();
  initReduceMotion();
}
