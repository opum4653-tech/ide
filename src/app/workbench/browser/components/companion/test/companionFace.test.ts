/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  buildCompanionMouthPath,
  computeBlinkScaleY,
  computeCompanionEyeGaze,
  computeIdleGlanceOffset,
  resolveCompanionMood,
} from "../companionFace";

describe("companionFace kinematics and mood", () => {
  it("tracks cursor gaze direction accurately relative to companion center", () => {
    const bounds = { x: 500, y: 500, width: 80, height: 80 };
    const right = computeCompanionEyeGaze(800, 540, bounds);
    expect(right.x).toBeGreaterThan(0.9);
    expect(Math.abs(right.y)).toBeLessThan(0.05);

    const topLeft = computeCompanionEyeGaze(200, 200, bounds);
    expect(topLeft.x).toBeLessThan(-0.5);
    expect(topLeft.y).toBeLessThan(-0.5);

    const deadCenter = computeCompanionEyeGaze(540, 540, bounds);
    expect(deadCenter).toEqual({ x: 0, y: 0 });
  });

  it("switches mouth path between smiling working state and sad idle state", () => {
    expect(resolveCompanionMood(true, "idle")).toBe("working");
    expect(resolveCompanionMood(false, "observing")).toBe("working");
    expect(resolveCompanionMood(false, "acting")).toBe("working");
    expect(resolveCompanionMood(false, "stopped")).toBe("idle");
    expect(resolveCompanionMood(false, "idle")).toBe("idle");

    expect(buildCompanionMouthPath("working")).not.toBe(buildCompanionMouthPath("idle"));
    expect(buildCompanionMouthPath("working")).toContain("75");
    expect(buildCompanionMouthPath("idle")).toContain("61");
    // Ensure mouth Y coordinates stay comfortably separated below eyes (bottom y ~= 46).
    const idleCoords = buildCompanionMouthPath("idle").match(/\d+/g)!.map(Number);
    const yValues = idleCoords.filter((_, i) => i % 2 === 1);
    expect(Math.min(...yValues)).toBeGreaterThan(58);
  });

  it("produces natural bounded blink and periodic idle eye glance offsets", () => {
    expect(computeBlinkScaleY(70)).toBeLessThan(0.2);
    expect(computeBlinkScaleY(600)).toBe(1);
    expect(computeIdleGlanceOffset(2000, 200)).toEqual({ x: 0, y: 0 });
    const glance = computeIdleGlanceOffset(2500, 2500);
    expect(Math.abs(glance.x)).toBeLessThanOrEqual(0.45);
  });
});
