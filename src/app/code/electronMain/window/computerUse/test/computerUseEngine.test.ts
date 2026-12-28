/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from "vitest";
import type { ComputerUseDisplayInfo } from "../../../../../platform/agent/common/contracts/computerUse";
import { dipToPhysicalPoint, resolveScreenDipPoint } from "../dpiMapper";
import { redactBitmapRegions } from "../captureService";
import { ComputerUseInterruptMonitor } from "../interruptMonitor";

vi.mock("electron", () => ({
  desktopCapturer: { getSources: vi.fn(async () => []) },
  nativeImage: { createFromBitmap: vi.fn() },
  globalShortcut: { register: vi.fn(() => true), unregister: vi.fn() },
  screen: {
    getPrimaryDisplay: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1 }),
    getAllDisplays: () => [],
    getCursorScreenPoint: () => ({ x: 100, y: 100 }),
  },
}));

describe("Electron Main Computer Use Engine", () => {
  const displays: ComputerUseDisplayInfo[] = [
    {
      id: "1",
      label: "Primary 150%",
      bounds: { x: 0, y: 0, width: 1280, height: 720 },
      workArea: { x: 0, y: 0, width: 1280, height: 680 },
      scaleFactor: 1.5,
      isPrimary: true,
    },
    {
      id: "2",
      label: "Secondary 100%",
      bounds: { x: 1280, y: 0, width: 1920, height: 1080 },
      workArea: { x: 1280, y: 0, width: 1920, height: 1040 },
      scaleFactor: 1,
      isPrimary: false,
    },
  ];

  it("maps normalized coordinates across multi-monitor DPI setups and clamps edges", () => {
    const centerPrimary = resolveScreenDipPoint(displays, { x: 500, y: 500, normalized: true, displayId: "1" });
    expect(centerPrimary.x).toBeGreaterThanOrEqual(638);
    expect(centerPrimary.x).toBeLessThanOrEqual(642);
    expect(centerPrimary.y).toBeGreaterThanOrEqual(358);
    expect(centerPrimary.y).toBeLessThanOrEqual(362);

    const physPrimary = dipToPhysicalPoint(displays, 640, 360);
    expect(physPrimary).toEqual({ x: 960, y: 540 });

    const clamped = resolveScreenDipPoint(displays, { x: 99999, y: -50, normalized: false, displayId: "2" });
    expect(clamped.display.id).toBe("2");
    expect(clamped.x).toBe(3199);
    expect(clamped.y).toBe(0);
  });

  it("redacts sensitive password pixel rectangles in-place inside BGRA bitmap", () => {
    const width = 10;
    const height = 10;
    const bgra = Buffer.alloc(width * height * 4, 255);
    const count = redactBitmapRegions(
      bgra,
      width,
      height,
      1,
      1,
      { x: 0, y: 0 },
      [{ x: 2, y: 2, width: 3, height: 2 }],
    );
    expect(count).toBe(1);
    const insideIdx = (2 * width + 2) * 4;
    expect(bgra[insideIdx]).toBe(18);
    expect(bgra[insideIdx + 3]).toBe(255);
    const outsideIdx = 0;
    expect(bgra[outsideIdx]).toBe(255);
  });

  it("triggers emergency stop and manual interrupt state transitions cleanly", () => {
    const monitor = new ComputerUseInterruptMonitor();
    expect(monitor.check().interrupted).toBe(false);
    monitor.triggerStop("emergency_stop");
    expect(monitor.check()).toEqual({ interrupted: true, reason: "emergency_stop" });
    monitor.clear();
    expect(monitor.check().interrupted).toBe(false);
    monitor.dispose();
  });
});
