/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile } from "node:fs/promises";
import {
  resizeImage as ninsorAgentResizeImage,
  convertToPng as ninsorAgentConvertToPng,
  detectSupportedImageMimeTypeFromFile as ninsorAgentDetectSupportedImageMimeTypeFromFile,
  formatDimensionNote as ninsorAgentFormatDimensionNote,
} from "@earendil-works/pi-coding-agent";

export interface ResizedImagePayload {
   
  data: string;
   
  mimeType: string;
   
  originalWidth?: number;
  originalHeight?: number;
   
  width?: number;
  height?: number;
   
  wasResized?: boolean;
   
  note?: string;
}

export interface ResizeOptions {
  maxWidth?: number;
  maxHeight?: number;
  maxBytes?: number;
  jpegQuality?: number;
}

export async function resizeImage(
  bytes: Uint8Array,
  mimeType: string,
  options?: ResizeOptions,
): Promise<ResizedImagePayload | null> {
  const result = await ninsorAgentResizeImage(bytes, mimeType, options);
  if (!result) return null;
  return {
    data: result.data,
    mimeType: result.mimeType,
    originalWidth: result.originalWidth,
    originalHeight: result.originalHeight,
    width: result.width,
    height: result.height,
    wasResized: result.wasResized,
    note: ninsorAgentFormatDimensionNote(result),
  };
}

export async function convertToPng(
  base64Data: string,
  mimeType: string,
): Promise<{ data: string; mimeType: string } | null> {
  return ninsorAgentConvertToPng(base64Data, mimeType);
}

export async function detectSupportedImageMimeTypeFromFile(filePath: string): Promise<string | null> {
  return ninsorAgentDetectSupportedImageMimeTypeFromFile(filePath);
}

export async function readAndResizeImage(
  filePath: string,
  options?: ResizeOptions,
): Promise<ResizedImagePayload | null> {
  const detected = await ninsorAgentDetectSupportedImageMimeTypeFromFile(filePath);
  if (!detected) return null;
  const bytes = await readFile(filePath);
  return resizeImage(bytes, detected, options);
}
