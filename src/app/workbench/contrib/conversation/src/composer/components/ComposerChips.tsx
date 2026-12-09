/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { X } from "lucide-react";
import { Modal } from "@app/ui-primitives";
import { FileIcon } from "@/lib/files/fileIcons";
import type { ImageAttachment } from "../../components/Composer";
import { blockLabel, type ContentBlock } from "@app/ui-contract/markdown/content-blocks";

export function ComposerBlocks({
  blocks,
  fullTitle,
}: {
  blocks: readonly ContentBlock[];
  fullTitle?: string;
}) {
  if (!blocks || blocks.length === 0) return null;
  return (
    <div className="composer-blocks" title={fullTitle}>
      {blocks.map((b) => (
        <span key={b.id} className="composer-blocks__chip">
          {blockLabel(b)}
        </span>
      ))}
    </div>
  );
}

export function ComposerAttachmentChips({
  attachments,
  onRemove,
}: {
  attachments: readonly string[];
  onRemove: (path: string) => void;
}) {
  if (!attachments || attachments.length === 0) return null;
  return (
    <div className="composer-attachments">
      {attachments.map((path) => {
        const fileName = path.replace(/\\/g, "/").split("/").pop() ?? path;
        return (
          <span key={path} className="composer-attachments__chip" title={path}>
            <FileIcon fileName={fileName} />
            <span className="composer-attachments__chip-name">{fileName}</span>
            <button
              type="button"
              className="composer-attachments__chip-remove"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(path);
              }}
              aria-label="Remove attachment"
            >
              <X size={13} strokeWidth={2} />
            </button>
          </span>
        );
      })}
    </div>
  );
}

export function ComposerImageAttachmentChips({
  images,
  onRemove,
}: {
  images: readonly ImageAttachment[];
  onRemove: (id: string) => void;
}) {
  const [previewImage, setPreviewImage] = useState<{ src: string; alt: string } | null>(null);
  if (!images || images.length === 0) return null;
  return (
    <>
      <div className="composer-image-attachments" role="list" aria-label="Image attachments">
        {images.map((img) =>
          img.kind === "file" ? (
            <span
              key={img.id}
              className="composer-attachments__chip"
              title={img.name ?? img.mediaType}
              role="listitem"
            >
              <FileIcon fileName={img.name ?? "pasted-text.txt"} />
              <span className="composer-attachments__chip-name">
                {img.name ?? "pasted-text.txt"}
              </span>
              <button
                type="button"
                className="composer-attachments__chip-remove"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(img.id);
                }}
                aria-label="Remove attachment"
              >
                <X size={13} strokeWidth={2} />
              </button>
            </span>
          ) : (
            <span
              key={img.id}
              className="composer-image-attachments__chip"
              title={img.name ?? img.mediaType}
              role="listitem"
            >
              <button
                type="button"
                className="composer-image-attachments__trigger"
                onClick={(e) => {
                  e.stopPropagation();
                  setPreviewImage({
                    src: `data:${img.mediaType};base64,${img.data}`,
                    alt: img.name ?? "pasted image",
                  });
                }}
                aria-label={`Preview ${img.name ?? "pasted image"}`}
              >
                <img
                  className="composer-image-attachments__thumb"
                  src={`data:${img.mediaType};base64,${img.data}`}
                  alt={img.name ?? "pasted image"}
                />
              </button>
              <button
                type="button"
                className="composer-image-attachments__remove"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(img.id);
                }}
                aria-label="Remove image"
              >
                <X size={11} strokeWidth={2.2} />
              </button>
            </span>
          ),
        )}
      </div>
      <Modal
        open={previewImage !== null}
        onClose={() => setPreviewImage(null)}
        unstyledBody
        className="file-preview__modal-dialog"
        ariaLabel={previewImage?.alt ?? "Image preview"}
      >
        {previewImage ? (
          <img
            className="file-preview__modal-img"
            src={previewImage.src}
            alt={previewImage.alt}
          />
        ) : null}
      </Modal>
    </>
  );
}
