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

export const DEFAULT_TOUR_STEPS: TourStep[] = [
  {
    id: "welcome",
    title: "欢迎来到 NinIDE",
    body: "一个本地优先的 AI 工作台:会话、文件、技能都在你自己的机器上。",
    placement: "center",
  },
  {
    id: "sidebar",
    title: "左侧是会话与工作区",
    body: "在这里切换对话、工作区、技能与邮件;宽度可以拖拽,状态会记住。",
    target: "sidebar",
    placement: "right",
  },
  {
    id: "composer",
    title: "底部输入框是任务入口",
    body: "输入任务后回车即可;输入 / 唤起命令与技能,输入 @ 引用文件。",
    target: "composer",
    placement: "top",
  },
  {
    id: "workbench",
    title: "右侧工作台承接产物",
    body: "生成的文档、表格、代码会以 artifact 形式出现在这里,可多标签切换。",
    target: "workbench",
    placement: "left",
  },
  {
    id: "settings",
    title: "一切可配置",
    body: "主题、模型、数据目录、插件市场都在设置里。随时可从这里重新观看引导。",
    target: "settings-entry",
    placement: "bottom",
  },
];
