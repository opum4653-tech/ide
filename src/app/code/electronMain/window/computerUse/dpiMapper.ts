/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Display } from "electron";
import type { ComputerUseBounds, ComputerUseDisplayInfo } from "../../../../platform/agent/common/contracts/computerUse";

export function toComputerUseDisplayInfo(display: Display, primaryId: number): ComputerUseDisplayInfo {
  return {
    id: String(display.id),
    label: display.label || `Display ${display.id}`,
    bounds: { ...display.bounds },
    workArea: { ...display.workArea },
    scaleFactor: display.scaleFactor || 1,
    isPrimary: display.id === primaryId,
  };
}

export function selectTargetDisplay(
  displays: readonly ComputerUseDisplayInfo[],
  displayId?: string,
): ComputerUseDisplayInfo {
  if (displayId) {
    const exact = displays.find((d) => d.id === displayId);
    if (exact) return exact;
  }
  return displays.find((d) => d.isPrimary) ?? displays[0] ?? {
    id: "0",
    label: "Primary Display",
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    scaleFactor: 1,
    isPrimary: true,
  };
}

/**
 * Converts normalized `[0..1000]` image coordinates (or logical DIP coords relative to the
 * active screenshot) into global Electron DIP screen coordinates clamped to the target display.
 */
export function resolveScreenDipPoint(
  displays: readonly ComputerUseDisplayInfo[],
  input: { x: number; y: number; normalized?: boolean; displayId?: string },
): { x: number; y: number; display: ComputerUseDisplayInfo } {
  const display = selectTargetDisplay(displays, input.displayId);
  const rawX = Number.isFinite(input.x) ? input.x : 0;
  const rawY = Number.isFinite(input.y) ? input.y : 0;

  let dipX: number;
  let dipY: number;
  if (input.normalized) {
    const nx = Math.max(0, Math.min(1000, rawX)) / 1000;
    const ny = Math.max(0, Math.min(1000, rawY)) / 1000;
    dipX = display.bounds.x + Math.round(nx * Math.max(1, display.bounds.width - 1));
    dipY = display.bounds.y + Math.round(ny * Math.max(1, display.bounds.height - 1));
  } else {
    dipX = Math.round(rawX);
    dipY = Math.round(rawY);
  }

  return clampPointToDisplays(displays, dipX, dipY, display);
}

export function clampPointToDisplays(
  displays: readonly ComputerUseDisplayInfo[],
  x: number,
  y: number,
  fallbackDisplay?: ComputerUseDisplayInfo,
): { x: number; y: number; display: ComputerUseDisplayInfo } {
  for (const d of displays) {
    if (
      x >= d.bounds.x &&
      x < d.bounds.x + d.bounds.width &&
      y >= d.bounds.y &&
      y < d.bounds.y + d.bounds.height
    ) {
      return { x: Math.round(x), y: Math.round(y), display: d };
    }
  }
  const target = fallbackDisplay ?? selectTargetDisplay(displays);
  const clampedX = Math.max(target.bounds.x, Math.min(target.bounds.x + target.bounds.width - 1, Math.round(x)));
  const clampedY = Math.max(target.bounds.y, Math.min(target.bounds.y + target.bounds.height - 1, Math.round(y)));
  return { x: clampedX, y: clampedY, display: target };
}

/**
 * Converts global logical DIP coordinates into Win32 physical screen pixels for SendInput.
 */
export function dipToPhysicalPoint(
  displays: readonly ComputerUseDisplayInfo[],
  dipX: number,
  dipY: number,
): { x: number; y: number } {
  const { x, y, display } = clampPointToDisplays(displays, dipX, dipY);
  const scale = display.scaleFactor || 1;
  return {
    x: Math.round(display.bounds.x * scale + (x - display.bounds.x) * scale),
    y: Math.round(display.bounds.y * scale + (y - display.bounds.y) * scale),
  };
}

export function physicalBoundsToDip(
  bounds: ComputerUseBounds,
  display: ComputerUseDisplayInfo,
): ComputerUseBounds {
  const scale = display.scaleFactor || 1;
  return {
    x: Math.round(bounds.x / scale),
    y: Math.round(bounds.y / scale),
    width: Math.max(1, Math.round(bounds.width / scale)),
    height: Math.max(1, Math.round(bounds.height / scale)),
  };
}
