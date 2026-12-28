/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, Download, X, ZoomIn, ZoomOut } from "lucide-react";

export interface ImagePreviewItem {
  src: string;
  name?: string;
  alt?: string;
}

export interface ImagePreviewModalProps {
  open: boolean;
  items: readonly ImagePreviewItem[];
  initialIndex?: number;
  onClose: () => void;
}

export function ImagePreviewModal({
  open,
  items,
  initialIndex = 0,
  onClose,
}: ImagePreviewModalProps) {
  const safeInitial = items.length > 0
    ? Math.min(Math.max(0, initialIndex), items.length - 1)
    : 0;
  const [index, setIndex] = useState(safeInitial);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (open) {
      setIndex(safeInitial);
      setZoomed(false);
    }
  }, [open, safeInitial]);

  const count = items.length;
  const current = count > 0 ? items[Math.min(index, count - 1)] : null;
  const canNavigate = count > 1;

  const step = useCallback((delta: -1 | 1) => {
    if (count <= 1) return;
    setZoomed(false);
    setIndex((prev) => (prev + delta + count) % count);
  }, [count]);

  useEffect(() => {
    if (!open || !canNavigate) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        step(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        step(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, canNavigate, step]);

  const handleDownload = () => {
    if (!current) return;
    const anchor = document.createElement("a");
    anchor.href = current.src;
    anchor.download = current.name || "image";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  if (!open || !current) return null;

  const displayName = current.name || current.alt || "Image preview";

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="img-lightbox__backdrop" />
        <Dialog.Content
          className="img-lightbox__content"
          aria-label={displayName}
          onEscapeKeyDown={() => onClose()}
          onInteractOutside={() => onClose()}
        >
          <div className="img-lightbox__toolbar">
            <Dialog.Title className="img-lightbox__title" title={displayName}>
              {displayName}
            </Dialog.Title>
            {canNavigate && (
              <span className="img-lightbox__counter" aria-live="polite">
                {index + 1} / {count}
              </span>
            )}
            <div className="img-lightbox__actions">
              <button
                type="button"
                className="img-lightbox__btn"
                onClick={() => setZoomed((z) => !z)}
                aria-label={zoomed ? "Fit image to screen" : "Zoom image"}
                title={zoomed ? "Fit" : "Zoom"}
              >
                {zoomed ? <ZoomOut size={16} strokeWidth={1.75} /> : <ZoomIn size={16} strokeWidth={1.75} />}
              </button>
              <button
                type="button"
                className="img-lightbox__btn"
                onClick={handleDownload}
                aria-label="Download image"
                title="Download"
              >
                <Download size={16} strokeWidth={1.75} />
              </button>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="img-lightbox__btn"
                  aria-label="Close image preview"
                  title="Close (Esc)"
                >
                  <X size={18} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
          </div>

          <div
            className="img-lightbox__stage"
            onClick={(event) => {
              if (event.target === event.currentTarget) onClose();
            }}
          >
            {canNavigate && (
              <button
                type="button"
                className="img-lightbox__nav img-lightbox__nav--prev"
                onClick={() => step(-1)}
                aria-label="Previous image"
              >
                <ChevronLeft size={22} strokeWidth={1.75} />
              </button>
            )}
            <img
              className={zoomed ? "img-lightbox__img img-lightbox__img--zoomed" : "img-lightbox__img"}
              src={current.src}
              alt={current.alt || displayName}
              onClick={() => setZoomed((z) => !z)}
            />
            {canNavigate && (
              <button
                type="button"
                className="img-lightbox__nav img-lightbox__nav--next"
                onClick={() => step(1)}
                aria-label="Next image"
              >
                <ChevronRight size={22} strokeWidth={1.75} />
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
