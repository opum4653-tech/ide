/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { getCurrentWebview } from "@app/platform/electron-api";
import {
  collectDroppedPaths,
  isDragDrop,
  isDragHovering,
  type DragDropEvent,
} from "@app/platform/files/drop-utils";
import { pickFiles as pickComposerFiles, pickImages as pickComposerImages, readImageFile as readComposerImageFile, readImagePath } from "./sendPayload";

const DROPPED_IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;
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

  const readImageFile = (file: File): Promise<ImageAttachment | null> =>
    readComposerImageFile(file, onToast);

  const pickFiles = () => pickComposerFiles(setAttachments);

  const pickImages = () => pickComposerImages(setImages, onToast);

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
            const imagePaths = incoming.filter((p) => DROPPED_IMAGE_RE.test(p));
            const otherPaths = incoming.filter((p) => !DROPPED_IMAGE_RE.test(p));
            if (otherPaths.length > 0) {
              setAttachments((prev) => {
                const seen = new Set(prev);
                const out = [...prev];
                for (const p of otherPaths) {
                  if (!seen.has(p)) {
                    seen.add(p);
                    out.push(p);
                  }
                }
                return out;
              });
            }
            if (imagePaths.length > 0) {
              void (async () => {
                for (const p of imagePaths) {
                  const img = await readImagePath(p, onToast);
                  if (img) setImages((prev) => [...prev, img]);
                }
              })();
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
