/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Skeleton } from "@ninide/ui-primitives";
import { loadPdfJs } from "../../controller/pdfjsLoader";

const MAX_INITIAL_PAGES = 3;
 
const MAX_PAGE_WIDTH = 720;

type PdfDocument = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<{
    getViewport: (options: { scale: number }) => { width: number; height: number };
    render: (options: { canvas: HTMLCanvasElement; viewport: unknown; transform?: [number, number, number, number, number, number] }) => { promise: Promise<void> };
    cleanup: () => void;
  }>;
  destroy?: () => Promise<void> | void;
};

function base64ToBytes(content: string): Uint8Array {
  const comma = content.indexOf(",");
  const base64 = comma === -1 ? content : content.slice(comma + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function PdfJsPreview({
  filename,
  content,
  fallback,
}: {
  filename: string;
  content: string;
   
  fallback: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const renderMoreRef = useRef<(() => Promise<void>) | null>(null);
  const renderedPagesRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [renderedPages, setRenderedPages] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | null = null;
    let loadingTask: { promise: Promise<unknown>; destroy?: () => Promise<void> | void } | null = null;
    renderMoreRef.current = null;
    renderedPagesRef.current = 0;
    loadingMoreRef.current = false;
    setFailed(false);
    setPageCount(null);
    setRenderedPages(0);
    setLoadingMore(false);
    (async () => {
      try {
        const pdfjs = await loadPdfJs();
        const task = pdfjs.getDocument({ data: base64ToBytes(content) });
        loadingTask = task;
        const destroyTask = task.destroy;
        const doc = await task.promise as PdfDocument;
        destroy = () =>
          void (typeof destroyTask === "function"
            ? destroyTask.call(loadingTask)
            : (doc as unknown as { destroy: () => Promise<void> | void }).destroy());
        if (cancelled) {
          destroy();
          return;
        }
        setPageCount(doc.numPages);
        const containerWidth =
          scrollRef.current?.clientWidth || MAX_PAGE_WIDTH;
        const dpr = window.devicePixelRatio || 1;
        const renderRange = async (start: number, end: number) => {
          for (let n = start; n <= end; n++) {
            const page = await doc.getPage(n);
            if (cancelled) {
              page.cleanup();
              return;
            }
            const base = page.getViewport({ scale: 1 });
            const scale = Math.min(
              1.6,
              Math.max(0.4, containerWidth / base.width),
            );
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement("canvas");
            canvas.className = "file-preview__pdf-page";
            canvas.dataset.page = String(n);
            canvas.width = Math.floor(viewport.width * dpr);
            canvas.height = Math.floor(viewport.height * dpr);
            canvas.style.width = `${Math.floor(viewport.width)}px`;
            canvas.style.height = `${Math.floor(viewport.height)}px`;
            await page.render({
              canvas,
              viewport,
              transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
            }).promise;
            page.cleanup();
            if (cancelled) return;
            scrollRef.current?.appendChild(canvas);
          }
        };
        const initial = Math.min(doc.numPages, MAX_INITIAL_PAGES);
        await renderRange(1, initial);
        if (cancelled) return;
        renderedPagesRef.current = initial;
        setRenderedPages(initial);
        renderMoreRef.current = async () => {
          if (cancelled || loadingMoreRef.current || renderedPagesRef.current >= doc.numPages) return;
          loadingMoreRef.current = true;
          setLoadingMore(true);
          try {
            const nextStart = renderedPagesRef.current + 1;
            await renderRange(nextStart, doc.numPages);
            if (!cancelled) {
              renderedPagesRef.current = doc.numPages;
              setRenderedPages(doc.numPages);
            }
          } catch {
            if (!cancelled) setFailed(true);
          } finally {
            loadingMoreRef.current = false;
            if (!cancelled) setLoadingMore(false);
          }
        };
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      renderMoreRef.current = null;
      if (loadingTask && typeof loadingTask.destroy === "function") {
        void loadingTask.destroy();
      } else {
        destroy?.();
      }
    };
  }, [content]);

  if (failed) return <>{fallback}</>;

  return (
    <div className="file-preview file-preview--pdf file-preview--pdfjs">
      <div className="file-preview__head">
        <span className="file-preview__name">{filename}</span>
        <span className="file-preview__kind">PDF</span>
        {pageCount !== null && (
          <span className="file-preview__pdf-meta">{pageCount} pages</span>
        )}
      </div>
      <div className="file-preview__pdf-scroll" ref={scrollRef}>
        {renderedPages === 0 && (
          <div className="file-preview__pdf-loading" role="status" aria-busy="true">
            <Skeleton count={6} height={28} />
          </div>
        )}
        {pageCount !== null && renderedPages > 0 && renderedPages < pageCount && (
          <button
            type="button"
            className="file-preview__pdf-more"
            onClick={() => void renderMoreRef.current?.()}
            disabled={loadingMore}
          >
            {loadingMore ? "Loading pages…" : "Load more pages"}
          </button>
        )}
      </div>
    </div>
  );
}
