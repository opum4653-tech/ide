/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { ImagePreviewModal, type ImagePreviewItem } from "@app/dialogs";
import { detectPreviewKind } from "@app/platform/files/fileKind";

export interface ImageAttachmentPart {
  id?: string;
  name?: string;
  mediaType?: string;
  data: string;
}

export function isImageAttachment(part: { name?: string; mediaType?: string }): boolean {
  if (part.mediaType && /^image\//i.test(part.mediaType.trim())) return true;
  if (part.name && detectPreviewKind(part.name) === "image") return true;
  return false;
}

export function toImageDataUrl(mediaType: string | undefined, data: string): string {
  if (data.startsWith("data:")) return data;
  return `data:${mediaType || "image/png"};base64,${data}`;
}

export function ComposerImageStrip({
  images,
  onRemove,
}: {
  images: readonly ImageAttachmentPart[];
  onRemove: (id: string) => void;
}) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const previewItems = useMemo<ImagePreviewItem[]>(
    () =>
      images.map((img, i) => ({
        src: toImageDataUrl(img.mediaType, img.data),
        name: img.name || `image-${i + 1}`,
        alt: img.name || "Attached image",
      })),
    [images],
  );

  if (images.length === 0) return null;

  return (
    <>
      <div className="composer-image-attachments" role="list" aria-label="Image attachments">
        {images.map((img, i) => {
          const item = previewItems[i];
          const key = img.id ?? `${item.name}-${i}`;
          const label = img.name || "Attached image";
          return (
            <span
              key={key}
              className="composer-image-attachments__chip"
              title={label}
              role="listitem"
            >
              <button
                type="button"
                className="composer-image-attachments__trigger"
                onClick={(e) => {
                  e.stopPropagation();
                  setPreviewIndex(i);
                }}
                aria-label={`Preview ${label}`}
              >
                <img
                  className="composer-image-attachments__thumb"
                  src={item.src}
                  alt={label}
                />
              </button>
              <button
                type="button"
                className="composer-image-attachments__remove"
                onClick={(e) => {
                  e.stopPropagation();
                  if (img.id) onRemove(img.id);
                }}
                aria-label={`Remove ${label}`}
              >
                <X size={12} strokeWidth={2.2} />
              </button>
            </span>
          );
        })}
      </div>
      <ImagePreviewModal
        open={previewIndex !== null}
        items={previewItems}
        initialIndex={previewIndex ?? 0}
        onClose={() => setPreviewIndex(null)}
      />
    </>
  );
}

export function MessageImageGallery({
  images,
}: {
  images: readonly ImageAttachmentPart[];
}) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const previewItems = useMemo<ImagePreviewItem[]>(
    () =>
      images.map((img, i) => ({
        src: toImageDataUrl(img.mediaType, img.data),
        name: img.name || `image-${i + 1}`,
        alt: img.name || "Sent image",
      })),
    [images],
  );

  if (images.length === 0) return null;

  const single = images.length === 1;

  return (
    <>
      <div
        className={single ? "msg-images msg-images--single" : "msg-images msg-images--grid"}
        role="list"
        aria-label="Sent images"
      >
        {previewItems.map((item, i) => (
          <div key={`${item.name}-${i}`} role="listitem">
            <button
              type="button"
              className="msg-images__card"
              onClick={() => setPreviewIndex(i)}
              aria-label={`Preview ${item.name}`}
              title={item.name}
            >
              <img className="msg-images__img" src={item.src} alt={item.alt || item.name} />
            </button>
          </div>
        ))}
      </div>
      <ImagePreviewModal
        open={previewIndex !== null}
        items={previewItems}
        initialIndex={previewIndex ?? 0}
        onClose={() => setPreviewIndex(null)}
      />
    </>
  );
}
