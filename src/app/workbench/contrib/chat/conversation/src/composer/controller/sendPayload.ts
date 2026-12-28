/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from "path-browserify";
import mimeDb from "mime-db";
import { localize } from "@app/nls";
import { invoke, openPaths } from "@app/platform/electronApi";
import type { ImageAttachment } from "./types";

const extToMime = new Map<string, string>();
for (const [mimeType, entry] of Object.entries(mimeDb)) {
  if (entry.extensions) {
    for (const ext of entry.extensions) {
      if (!extToMime.has(ext)) extToMime.set(ext, mimeType);
    }
  }
}

export function lookupMimeByPath(filePath: string): string {
  const ext = path.extname(filePath).replace(/^\./, "").toLowerCase();
  return (ext ? extToMime.get(ext) : undefined) ?? "";
}

const SUPPORTED_IMAGE =
  /^image\/(png|jpe?g|webp|gif)$/i;
const SUPPORTED_DOC =
  /^(application\/pdf|text\/(plain|markdown|csv|html|xml)|application\/(json|xml|yaml)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))$/i;
const IMAGE_CAP = 16 * 1024 * 1024;
const FILE_CAP = 8 * 1024 * 1024;

export function readImageFile(
  file: File,
  onToast?: (msg: string) => void,
): Promise<ImageAttachment | null> {
  return new Promise((resolve) => {
    let kind: "image" | "file";
    let cap: number;
    let capLabel: string;
    if (SUPPORTED_IMAGE.test(file.type)) {
      kind = "image";
      cap = IMAGE_CAP;
      capLabel = "16MB";
    } else if (SUPPORTED_DOC.test(file.type)) {
      kind = "file";
      cap = FILE_CAP;
      capLabel = "8MB";
    } else {
      onToast?.(localize("composer.attachments.unsupportedType", "Unsupported file type: {0} (images/documents)", file.type || localize("common.unknown", "Unknown")));
      return resolve(null);
    }
    if (file.size > cap) {
      onToast?.(localize("composer.attachments.tooLarge", "Attachment too large (>{0}), rejected: {1}", capLabel, file.name || file.type));
      return resolve(null);
    }
    const reader = new FileReader();
    reader.onerror = () => {
      onToast?.(localize("composer.attachments.readFailed", "Failed to read attachment"));
      resolve(null);
    };
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") return resolve(null);

      const comma = result.indexOf(",");
      if (comma === -1) return resolve(null);
      const data = result.slice(comma + 1);
      resolve({
        id: `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        mediaType: file.type,
        data,
        name: file.name || undefined,
        kind,
      });
    };
    reader.readAsDataURL(file);
  });
}

export async function pickFiles(
  setAttachments: (updater: (prev: string[]) => string[]) => void,
  onToast?: (msg: string) => void,
): Promise<void> {
  try {
    const paths = await openPaths({ multiple: true });
    if (paths.length === 0) return;
    setAttachments((prev) => {
      const set = new Set(prev);
      paths.forEach((p) => set.add(p));
      return [...set];
    });
  } catch (err) {
    onToast?.(
      localize(
        "composer.attachments.filePickFailed",
        "Unable to open files: {0}",
        err instanceof Error ? err.message : String(err),
      ),
    );
  }
}

export async function readImagePath(
  filePath: string,
  onToast?: (msg: string) => void,
): Promise<ImageAttachment | null> {
  try {
    const mime = lookupMimeByPath(filePath) || "application/octet-stream";
    if (!SUPPORTED_IMAGE.test(mime)) {
      onToast?.(
        localize(
          "composer.attachments.unsupportedType",
          "Unsupported file type: {0} (images/documents)",
          mime,
        ),
      );
      return null;
    }
    const base64 = await invoke<string>("shellfs:read-file-base64", {
      path: filePath,
      maxBytes: IMAGE_CAP,
    });
    if (!base64 || typeof base64 !== "string") return null;
    return {
      id: `image_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      mediaType: mime,
      data: base64,
      name: path.basename(filePath.replace(/\\/g, "/")) || "image",
      kind: "image",
    };
  } catch (err) {
    onToast?.(
      localize(
        "composer.attachments.imageReadFailed",
        "Unable to read image: {0}",
        err instanceof Error ? err.message : String(err),
      ),
    );
    return null;
  }
}

export async function pickImages(
  setImages: (updater: (prev: ImageAttachment[]) => ImageAttachment[]) => void,
  onToast?: (msg: string) => void,
): Promise<void> {
  try {
    const paths = await openPaths({
      multiple: true,
      filters: [
        { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] },
      ],
    });
    if (paths.length === 0) return;
    for (const p of paths) {
      const img = await readImagePath(p, onToast);
      if (img) setImages((prev) => [...prev, img]);
    }
  } catch (err) {
    onToast?.(
      localize(
        "composer.attachments.imagePickFailed",
        "Unable to open images: {0}",
        err instanceof Error ? err.message : String(err),
      ),
    );
  }
}
