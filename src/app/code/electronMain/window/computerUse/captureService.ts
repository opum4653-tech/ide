/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { desktopCapturer, nativeImage, screen } from "electron";
import type {
  ComputerUseBounds,
  ComputerUseDisplayInfo,
  ComputerUseObservation,
} from "../../../../platform/agent/common/contracts/computerUse";
import { selectTargetDisplay, toComputerUseDisplayInfo } from "./dpiMapper";

const MAX_CAPTURE_EDGE_PX = 1568;

/**
 * Redacts sensitive screen regions (e.g. UIA `IsPassword` fields) directly in the BGRA
 * pixel buffer before any PNG/JPEG encoding leaves the host process.
 */
export function redactBitmapRegions(
  bitmap: Buffer,
  imageWidth: number,
  imageHeight: number,
  scaleX: number,
  scaleY: number,
  displayOrigin: { x: number; y: number },
  regions: readonly ComputerUseBounds[],
): number {
  if (regions.length === 0 || imageWidth <= 0 || imageHeight <= 0) return 0;
  let redacted = 0;

  for (const box of regions) {
    const startX = Math.max(0, Math.floor((box.x - displayOrigin.x) * scaleX));
    const startY = Math.max(0, Math.floor((box.y - displayOrigin.y) * scaleY));
    const endX = Math.min(imageWidth, Math.ceil((box.x + box.width - displayOrigin.x) * scaleX));
    const endY = Math.min(imageHeight, Math.ceil((box.y + box.height - displayOrigin.y) * scaleY));
    if (endX <= startX || endY <= startY) continue;
    redacted += 1;

    for (let y = startY; y < endY; y++) {
      const rowOffset = y * imageWidth * 4;
      for (let x = startX; x < endX; x++) {
        const px = rowOffset + x * 4;
        if (px + 3 < bitmap.length) {
          bitmap[px] = 18;     // B
          bitmap[px + 1] = 18; // G
          bitmap[px + 2] = 24; // R
          bitmap[px + 3] = 255;
        }
      }
    }
  }
  return redacted;
}

export function getDisplaySnapshotList(): {
  primary: ComputerUseDisplayInfo;
  all: ComputerUseDisplayInfo[];
} {
  const rawPrimary = screen.getPrimaryDisplay();
  const all = screen.getAllDisplays().map((d) => toComputerUseDisplayInfo(d, rawPrimary.id));
  const primary = selectTargetDisplay(all);
  return { primary, all };
}

export async function captureDesktopScreenshot(options: {
  displayId?: string;
  passwordRegions?: readonly ComputerUseBounds[];
  prevHash?: string;
}): Promise<{
  display: ComputerUseDisplayInfo;
  displays: ComputerUseDisplayInfo[];
  screenshot: ComputerUseObservation["screenshot"];
  passwordRedactedCount: number;
}> {
  const { primary, all } = getDisplaySnapshotList();
  const target = selectTargetDisplay(all, options.displayId ?? primary.id);
  const scale = target.scaleFactor || 1;
  const rawPixelWidth = Math.max(64, Math.round(target.bounds.width * scale));
  const rawPixelHeight = Math.max(64, Math.round(target.bounds.height * scale));
  const shrink = Math.min(1, MAX_CAPTURE_EDGE_PX / Math.max(rawPixelWidth, rawPixelHeight));
  const reqWidth = Math.max(64, Math.round(rawPixelWidth * shrink));
  const reqHeight = Math.max(64, Math.round(rawPixelHeight * shrink));

  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: reqWidth, height: reqHeight },
  });
  const source =
    sources.find((s) => s.display_id && s.display_id === target.id) ??
    sources[0];

  if (!source) {
    throw new Error("desktopCapturer returned no screen sources.");
  }

  let img = source.thumbnail;
  let size = img.getSize();
  if (size.width <= 0 || size.height <= 0) {
    throw new Error("Captured screen thumbnail was empty.");
  }

  let passwordRedactedCount = 0;
  const regions = options.passwordRegions ?? [];
  if (regions.length > 0) {
    const bitmap = Buffer.from(img.toBitmap());
    const scaleX = size.width / Math.max(1, target.bounds.width);
    const scaleY = size.height / Math.max(1, target.bounds.height);
    passwordRedactedCount = redactBitmapRegions(
      bitmap,
      size.width,
      size.height,
      scaleX,
      scaleY,
      { x: target.bounds.x, y: target.bounds.y },
      regions,
    );
    if (passwordRedactedCount > 0) {
      img = nativeImage.createFromBitmap(bitmap, { width: size.width, height: size.height });
    }
  }

  const jpgBuf = img.toJPEG(82);
  const hash = createHash("sha256").update(jpgBuf).digest("hex").slice(0, 16);
  const unchangedSinceLast = Boolean(options.prevHash && options.prevHash === hash);
  size = img.getSize();

  return {
    display: target,
    displays: all,
    passwordRedactedCount,
    screenshot: {
      mimeType: "image/jpeg",
      base64: unchangedSinceLast ? "" : jpgBuf.toString("base64"),
      logicalWidth: target.bounds.width,
      logicalHeight: target.bounds.height,
      imageWidth: size.width,
      imageHeight: size.height,
      hash,
      unchangedSinceLast,
    },
  };
}
