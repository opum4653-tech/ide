/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface DocxPreviewModule {
  renderAsync(
    data: Blob | ArrayBuffer | Uint8Array,
    bodyContainer: HTMLElement,
    styleContainer?: HTMLElement,
    userOptions?: Record<string, unknown>,
  ): Promise<unknown>;
}

export interface XlsxWorkbook {
  SheetNames: string[];
  Sheets: Record<string, unknown>;
}

export interface XlsxModule {
  read(data: unknown, opts?: Record<string, unknown>): XlsxWorkbook;
  utils: {
    sheet_to_html(worksheet: unknown, options?: Record<string, unknown>): string;
    sheet_to_json<T = unknown[]>(worksheet: unknown, options?: Record<string, unknown>): T[];
  };
}

export interface PptxPreviewer {
  preview(file: ArrayBuffer): Promise<unknown>;
  destroy?(): void;
}

export interface PptxPreviewModule {
  init(
    dom: HTMLElement,
    options: { width?: number; height?: number; mode?: "list" | "slide"; renderer?: string },
  ): PptxPreviewer;
}

function createCachedLoader<T>(load: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | null = null;
  return () => {
    if (!cached) {
      cached = load().catch((error: unknown) => {
         
        cached = null;
        throw error;
      });
    }
    return cached;
  };
}

function unwrapModule<T>(mod: unknown): T {
  const namespace = mod as { default?: unknown };
  return (namespace?.default ?? mod) as T;
}

export const loadDocxPreview = createCachedLoader<DocxPreviewModule>(async () =>
  unwrapModule<DocxPreviewModule>(await import("docx-preview")),
);

export const loadXlsx = createCachedLoader<XlsxModule>(async () =>
  unwrapModule<XlsxModule>(await import("xlsx")),
);

export const loadPptxPreview = createCachedLoader<PptxPreviewModule>(async () =>
  unwrapModule<PptxPreviewModule>(await import("pptx-preview")),
);
