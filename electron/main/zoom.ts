import { app, type WebContents } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ZOOM_MIN = -8;
const ZOOM_MAX = 5;
const ZOOM_FILE = () => join(app.getPath("userData"), "ninide.zoom.json");

export interface ZoomController {
  get(): number;
  set(level: number): number;
  zoomIn(): number;
  zoomOut(): number;
  reset(): number;
}

export function createZoomController(contents: WebContents): ZoomController {
  let zoomLevel = readZoomLevel();
  contents.setZoomLevel(zoomLevel);

  const set = (level: number): number => {
    zoomLevel = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, level));
    contents.setZoomLevel(zoomLevel);
    persistZoomLevel(zoomLevel);
    return zoomLevel;
  };

  return {
    get: () => zoomLevel,
    set,
    zoomIn: () => set(zoomLevel + 1),
    zoomOut: () => set(zoomLevel - 1),
    reset: () => set(0),
  };
}

function readZoomLevel(): number {
  try {
    const file = ZOOM_FILE();
    if (!existsSync(file)) return 0;
    const value = JSON.parse(readFileSync(file, "utf8")) as { zoomLevel?: unknown };
    return typeof value.zoomLevel === "number" && Number.isFinite(value.zoomLevel)
      ? Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, value.zoomLevel))
      : 0;
  } catch {
    return 0;
  }
}

function persistZoomLevel(zoomLevel: number): void {
  try {
    writeFileSync(ZOOM_FILE(), JSON.stringify({ zoomLevel }, null, 2), "utf8");
  } catch {
    // Zoom state must remain usable when persistence is unavailable.
  }
}
