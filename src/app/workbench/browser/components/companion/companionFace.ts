/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type CompanionMood = "working" | "idle";

export interface CompanionBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CompanionOverlayPayload {
  active: boolean;
  working: boolean;
  status: string;
  lookX: number;
  lookY: number;
  isDark?: boolean;
}

export interface CompanionGazeVector {
  x: number;
  y: number;
}

export function resolveCompanionMood(working: boolean, status?: string): CompanionMood {
  if (working) return "working";
  const s = String(status ?? "").toLowerCase();
  if (s === "observing" || s === "acting" || s === "working" || s === "running") {
    return "working";
  }
  return "idle";
}

export function computeCompanionEyeGaze(
  cursorX: number,
  cursorY: number,
  bounds: CompanionBounds,
  radiusScalePx = 150,
): CompanionGazeVector {
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const dx = cursorX - cx;
  const dy = cursorY - cy;
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist < 3) {
    return { x: 0, y: 0 };
  }
  const factor = Math.min(1, dist / Math.max(20, radiusScalePx));
  return {
    x: (dx / dist) * factor,
    y: (dy / dist) * factor,
  };
}

export function computeIdleGlanceOffset(timeMs: number, idleDurationMs: number): CompanionGazeVector {
  if (idleDurationMs < 1100) {
    return { x: 0, y: 0 };
  }
  const phase = (timeMs / 1000) * 1.4;
  return {
    x: Math.sin(phase) * 0.42,
    y: Math.cos(phase * 0.65) * 0.14,
  };
}

export function computeBlinkScaleY(timeMs: number): number {
  const cycleMs = 3400;
  const t = ((timeMs % cycleMs) + cycleMs) % cycleMs;
  if (t > 140) return 1;
  const progress = t / 140;
  const tri = progress < 0.5 ? progress * 2 : (1 - progress) * 2;
  return Math.max(0.08, 1 - tri * 0.92);
}

export function buildCompanionMouthPath(mood: CompanionMood): string {
  return mood === "working"
    ? "M 36 63 Q 50 75 64 63"
    : "M 37 71 Q 50 61 63 71";
}
