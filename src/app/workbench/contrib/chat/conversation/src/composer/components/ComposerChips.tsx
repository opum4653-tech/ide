/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { X } from "lucide-react";
import { FileIcon } from "@/lib/files/fileIcons";
import type { ImageAttachment } from "../../components/Composer";
import { blockLabel, type ContentBlock } from "@app/contract/markdown/contentBlocks";
import { ComposerImageStrip } from "../../parts/ImageAttachmentCard";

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
  if (!images || images.length === 0) return null;
  const docItems = images.filter((img) => img.kind === "file");
  const imageItems = images.filter((img) => img.kind !== "file");

  return (
    <>
      {docItems.map((img) => (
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
      ))}
      <ComposerImageStrip images={imageItems} onRemove={onRemove} />
    </>
  );
}
