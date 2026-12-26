/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import { registerGuardedTool } from "../../common/toolSafety";
import { resolveActiveCwd, resolveToolPath } from "../workspace/paths";

const MAX_IMAGE_FILE_SIZE = 10 * 1024 * 1024;
const MAX_IMAGE_EDGE_PX = 1568;

const IMAGE_MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
};

export function resolveImageMime(filePath: string): string | undefined {
  return IMAGE_MIME_BY_EXT[extname(filePath).toLowerCase()];
}

async function prepareImagePayload(
  raw: Buffer,
  mimeType: string,
): Promise<{ data: string; mimeType: string; width?: number; height?: number }> {
  if (process.env.APP_AGENT_WORKER !== "1") {
    try {
      const electronPkg = "electron";
      const electronMod = (await import(/* @vite-ignore */ electronPkg)) as {
        nativeImage?: {
          createFromBuffer?: (buf: Buffer) => {
            isEmpty: () => boolean;
            getSize: () => { width: number; height: number };
            resize: (opts: { width?: number; height?: number; quality?: "good" | "better" | "best" }) => {
              toPNG: () => Buffer;
              toJPEG: (q: number) => Buffer;
            };
          };
        };
      };
      const img = electronMod.nativeImage?.createFromBuffer?.(raw);
    if (img && !img.isEmpty()) {
      const size = img.getSize();
      if (size.width > MAX_IMAGE_EDGE_PX || size.height > MAX_IMAGE_EDGE_PX) {
        const scale = MAX_IMAGE_EDGE_PX / Math.max(size.width, size.height);
        const targetW = Math.max(1, Math.round(size.width * scale));
        const targetH = Math.max(1, Math.round(size.height * scale));
        const resized = img.resize({ width: targetW, height: targetH, quality: "better" });
        const encoded = mimeType === "image/jpeg" ? resized.toJPEG(88) : resized.toPNG();
        return {
          data: encoded.toString("base64"),
          mimeType: mimeType === "image/jpeg" ? "image/jpeg" : "image/png",
          width: targetW,
          height: targetH,
        };
      }
      return { data: raw.toString("base64"), mimeType, width: size.width, height: size.height };
    }
  } catch {
    // Non-Electron test/worker environment fallback: return original base64 buffer
  }
  }
  return { data: raw.toString("base64"), mimeType };
}

export function registerFsVisionTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "viewImage",
    label: "Inspect image file",
    description:
      "Read a local image file (PNG, JPG, WEBP, GIF, BMP) and return multimodal image data so vision-capable models can inspect screenshots, diagrams, or UI states.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string", description: "Path to the image file to inspect" },
      },
      required: ["filePath"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.filePath);
      const mimeType = resolveImageMime(absPath);
      if (!mimeType) {
        throw new Error(`Unsupported image extension for ${absPath}. Use read for text files.`);
      }
      const st = await stat(absPath);
      if (st.size > MAX_IMAGE_FILE_SIZE) {
        throw new Error(`Image file exceeds ${Math.round(MAX_IMAGE_FILE_SIZE / (1024 * 1024))}MB limit (${st.size} bytes).`);
      }
      const raw = await readFile(absPath);
      const payload = await prepareImagePayload(raw, mimeType);
      const dims = payload.width && payload.height ? ` (${payload.width}x${payload.height})` : "";
      return {
        content: [
          { type: "text", text: `Loaded image ${absPath} [${payload.mimeType}${dims}, ${raw.byteLength} bytes].` },
          { type: "image", data: payload.data, mimeType: payload.mimeType },
        ],
        details: {
          ok: true,
          path: absPath,
          mimeType: payload.mimeType,
          bytes: raw.byteLength,
          ...(payload.width ? { width: payload.width, height: payload.height } : {}),
        },
      };
    },
  });
}
