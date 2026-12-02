/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const TOUR_STORAGE_KEY = "ninide.tour.state";

export type TourPlacement = "top" | "bottom" | "left" | "right" | "center";

export interface TourStep {
  id: string;
  title: string;
  body?: string;
   
  target?: string;
  placement?: TourPlacement;
   
  padding?: number;
   
  whenMissing?: "skip" | "wait";
}

export interface TourRect {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export interface TourSize {
  width: number;
  height: number;
}

export interface TourStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function storageOrDefault(storage?: TourStorageLike | null): TourStorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function shouldAutoOpenTour(storage?: TourStorageLike | null): boolean {
  const target = storageOrDefault(storage);
  if (!target) return false;
  try {
    return target.getItem(TOUR_STORAGE_KEY) !== "seen";
  } catch {
    return false;
  }
}

export function markTourSeen(storage?: TourStorageLike | null): void {
  const target = storageOrDefault(storage);
  if (!target) return;
  try {
    target.setItem(TOUR_STORAGE_KEY, "seen");
  } catch {
     
  }
}

export function resetTour(storage?: TourStorageLike | null): void {
  const target = storageOrDefault(storage);
  if (!target || typeof target.removeItem !== "function") return;
  try {
    target.removeItem(TOUR_STORAGE_KEY);
  } catch {
     
  }
}

export function isTourTargetSelector(target?: string): boolean {
  if (!target) return false;
  const head = target[0];
  return head === "." || head === "#" || head === "[";
}

export function resolveTourTarget(
  target?: string,
  doc: Document | null = typeof document === "undefined" ? null : document,
): HTMLElement | null {
  if (!target || !doc) return null;
  const selector = isTourTargetSelector(target)
    ? target
    : `[data-tour="${target.replace(/"/g, '\\"')}"]`;
  try {
    const found = doc.querySelector(selector);
    return (found as HTMLElement | null) ?? null;
  } catch {
    return null;
  }
}

export function toTourRect(rect: {
  top: number;
  left: number;
  width: number;
  height: number;
}): TourRect {
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
  };
}

export function inflateTourRect(rect: TourRect, padding: number): TourRect {
  const pad = Number.isFinite(padding) ? Math.max(0, padding) : 0;
  return {
    top: rect.top - pad,
    left: rect.left - pad,
    width: rect.width + pad * 2,
    height: rect.height + pad * 2,
    right: rect.right + pad,
    bottom: rect.bottom + pad,
  };
}

export interface TourProbe {
  found: boolean;
   
  rect: TourRect | null;
}

export function probeTourStep(
  step: TourStep,
  doc: Document | null = typeof document === "undefined" ? null : document,
): TourProbe {
  if (!step.target) return { found: true, rect: null };
  const element = resolveTourTarget(step.target, doc);
  if (!element || typeof element.getBoundingClientRect !== "function") {
    return { found: false, rect: null };
  }
  const rect = toTourRect(element.getBoundingClientRect());
  return { found: true, rect: inflateTourRect(rect, step.padding ?? 6) };
}

const OPPOSITE: Record<TourPlacement, TourPlacement> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
  center: "center",
};

const MARGIN = 12;
const GAP = 14;

function clampNumber(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(value, max));
}

function placeFor(
  placement: TourPlacement,
  rect: TourRect,
  card: TourSize,
): { top: number; left: number } {
  switch (placement) {
    case "top":
      return {
        top: rect.top - card.height - GAP,
        left: rect.left + rect.width / 2 - card.width / 2,
      };
    case "bottom":
      return { top: rect.bottom + GAP, left: rect.left + rect.width / 2 - card.width / 2 };
    case "left":
      return {
        top: rect.top + rect.height / 2 - card.height / 2,
        left: rect.left - card.width - GAP,
      };
    case "right":
      return { top: rect.top + rect.height / 2 - card.height / 2, left: rect.right + GAP };
    case "center":
    default:
      return {
        top: rect.top + rect.height / 2 - card.height / 2,
        left: rect.left + rect.width / 2 - card.width / 2,
      };
  }
}

function fits(pos: { top: number; left: number }, card: TourSize, viewport: TourSize): boolean {
  return (
    pos.top >= MARGIN &&
    pos.left >= MARGIN &&
    pos.top + card.height <= viewport.height - MARGIN &&
    pos.left + card.width <= viewport.width - MARGIN
  );
}

export function computeCardPosition(
  rect: TourRect | null,
  placement: TourPlacement | undefined,
  card: TourSize,
  viewport: TourSize,
): { top: number; left: number; placement: TourPlacement } {
  const safeViewport: TourSize = {
    width: Math.max(card.width + MARGIN * 2, viewport.width || 0),
    height: Math.max(card.height + MARGIN * 2, viewport.height || 0),
  };
  const clamp = (pos: { top: number; left: number }) => ({
    top: clampNumber(pos.top, MARGIN, safeViewport.height - card.height - MARGIN),
    left: clampNumber(pos.left, MARGIN, safeViewport.width - card.width - MARGIN),
  });

  if (!rect) {
    const centered = {
      top: (safeViewport.height - card.height) / 2,
      left: (safeViewport.width - card.width) / 2,
    };
    return { ...clamp(centered), placement: "center" };
  }

  const primary: TourPlacement = placement ?? "bottom";
  const candidates: TourPlacement[] = [
    primary,
    OPPOSITE[primary],
    "bottom",
    "top",
    "right",
    "left",
  ];
  for (const candidate of candidates) {
    const pos = placeFor(candidate, rect, card);
    if (fits(pos, card, safeViewport)) return { ...pos, placement: candidate };
  }
  return { ...clamp(placeFor(primary, rect, card)), placement: primary };
}

export function findAvailableTourIndex(
  steps: TourStep[],
  from: number,
  doc: Document | null = typeof document === "undefined" ? null : document,
): number {
  for (let i = Math.max(0, from); i < steps.length; i += 1) {
    const probe = probeTourStep(steps[i], doc);
    if (probe.found) return i;
  }
  return -1;
}

import { localize } from "@ninide/nls";

export const DEFAULT_TOUR_STEPS: TourStep[] = [
  {
    id: "welcome",
    title: localize("onboarding.tour.welcome.title", "Welcome to NinIDE"),
    body: localize("onboarding.tour.welcome.body", "A local-first AI workbench: sessions, files, and skills all stay on your own machine."),
    placement: "center",
  },
  {
    id: "sidebar",
    title: localize("onboarding.tour.sidebar.title", "Sessions and workspace on the left"),
    body: localize("onboarding.tour.sidebar.body", "Switch chats, workspaces, skills, and mail here. Drag to resize; your layout is saved automatically."),
    target: "sidebar",
    placement: "right",
  },
  {
    id: "composer",
    title: localize("onboarding.tour.composer.title", "Composer at the bottom"),
    body: localize("onboarding.tour.composer.body", "Type a task and press Enter; type / for commands and skills, or @ to reference files."),
    target: "composer",
    placement: "top",
  },
  {
    id: "workbench",
    title: localize("onboarding.tour.workbench.title", "Workbench on the right"),
    body: localize("onboarding.tour.workbench.body", "Generated documents, tables, and code appear here as artifacts with multi-tab switching."),
    target: "workbench",
    placement: "left",
  },
  {
    id: "settings",
    title: localize("onboarding.tour.settings.title", "Everything is configurable"),
    body: localize("onboarding.tour.settings.body", "Themes, models, data directories, and plugin marketplaces live in Settings. Replay this tour anytime."),
    target: "settings-entry",
    placement: "bottom",
  },
];
