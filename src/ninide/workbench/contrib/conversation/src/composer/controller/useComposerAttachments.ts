/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { localize } from "@ninide/nls";
import { openPaths, getCurrentWebview } from "@ninide/platform/electron-api";
import {
  collectDroppedPaths,
  isDragDrop,
  isDragHovering,
  type DragDropEvent,
} from "@ninide/platform/files/drop-utils";
import type { ImageAttachment } from "./types";

export type UseComposerAttachmentsOptions = {
   
  onToast?: (msg: string) => void;
};

export type UseComposerAttachmentsResult = {
   
  attachments: string[];
  setAttachments: Dispatch<SetStateAction<string[]>>;
   
  images: ImageAttachment[];
  setImages: Dispatch<SetStateAction<ImageAttachment[]>>;
   
  imagesRef: MutableRefObject<ImageAttachment[]>;
   
  dragActive: boolean;
   
  pickFiles: () => Promise<void>;
   
  pickImages: () => Promise<void>;
   
  readImageFile: (file: File) => Promise<ImageAttachment | null>;
};

const SUPPORTED_IMAGE =
  /^image\/(png|jpe?g|webp|gif)$/i;
const SUPPORTED_DOC =
  /^(application\/pdf|text\/(plain|markdown|csv|html|xml)|application\/(json|xml|yaml)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))$/i;
const IMAGE_CAP = 16 * 1024 * 1024;
const FILE_CAP = 8 * 1024 * 1024;

export function useComposerAttachments(
  { onToast }: UseComposerAttachmentsOptions = {},
): UseComposerAttachmentsResult {
  const [attachments, setAttachments] = useState<string[]>([]);
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const imagesRef = useRef<ImageAttachment[]>([]);
  useEffect(() => {
    imagesRef.current = images;
  }, [images]);
  const [dragActive, setDragActive] = useState(false);

  const readImageFile = (file: File): Promise<ImageAttachment | null> => {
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
  };

  const pickFiles = async () => {
    try {
      const paths = await openPaths({ multiple: true });
      if (paths.length === 0) return;
      setAttachments((prev) => {
        const set = new Set(prev);
        paths.forEach((p) => set.add(p));
        return [...set];
      });
    } catch {
       
    }
  };

  const pickImages = async () => {
    try {
      const paths = await openPaths({
        multiple: true,
        filters: [
          { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] },
        ],
      });
      if (paths.length === 0) return;

      for (const p of paths) {
        try {

          const fileUrl = p.startsWith("file:") ? p : `file://${p}`;
          const resp = await fetch(fileUrl);
          const blob = await resp.blob();
          const ext = p.split("../composer").pop()?.toLowerCase() ?? "";
          const mime = blob.type || (ext === "jpg" ? "image/jpeg" : `image/${ext}`);
          const file = new File([blob], p.split(/[\\/]/).pop() ?? "image", { type: mime });
          const img = await readImageFile(file);
          if (img) setImages((prev) => [...prev, img]);
        } catch (err) {
          onToast?.(localize("composer.attachments.imageReadFailed", "Unable to read image: {0}", err instanceof Error ? err.message : String(err)));
        }
      }
    } catch {
       
    }
  };

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    try {
      const webview = getCurrentWebview();
      webview
        .onDragDropEvent((event) => {
           
          const e = event.payload as DragDropEvent;
          if (isDragDrop(e)) {
            const incoming = collectDroppedPaths(e.paths);
            if (incoming.length > 0) {
              setAttachments((prev) => {
                const seen = new Set(prev);
                const out = [...prev];
                for (const p of incoming) {
                  if (!seen.has(p)) {
                    seen.add(p);
                    out.push(p);
                  }
                }
                return out;
              });
            }
            setDragActive(false);
          } else {
            setDragActive(isDragHovering(e));
          }
        })
        .then((un) => {
          if (cancelled) {
             
            try {
              un();
            } catch {
               
            }
          } else {
            unlisten = un;
          }
        })
        .catch(() => {
           
        });
    } catch {
       
    }
    return () => {
      cancelled = true;
      if (unlisten) {
        try {
          unlisten();
        } catch {
           
        }
      }
    };
  }, []);

  return {
    attachments,
    setAttachments,
    images,
    setImages,
    imagesRef,
    dragActive,
    pickFiles,
    pickImages,
    readImageFile,
  };
}
