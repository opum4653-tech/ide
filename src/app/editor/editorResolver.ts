/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  detectPreviewKind,
  isSvgFile,
  type PreviewKind,
} from "@app/platform/files/fileKind";

/**
 * VS Code IEditorResolverService-aligned view identifiers for the workspace editor host.
 */
export type EditorViewId =
  | "monacoCode"
  | "monacoDiff"
  | "mediaImage"
  | "svgPreview"
  | "svgSource"
  | "markdownPreview"
  | "htmlWidget"
  | "pdfPreview"
  | "officePreview"
  | "mediaAudio"
  | "mediaVideo"
  | "binaryFallback";

export interface OpenEditorOptions {
  /** Reuse the active unmodified preview tab when preview editors are enabled. */
  preview?: boolean;
  /** Pin the editor tab (forces permanent non-preview tab). */
  pinned?: boolean;
  /** Reveal and select this 1-based line range after opening. */
  line?: number;
  endLine?: number;
  /** Explicitly choose an alternate registered editor view (e.g. svgSource vs svgPreview). */
  overrideViewId?: EditorViewId;
  /** Workspace root directory used to resolve relative paths. */
  cwd?: string;
}

export interface EditorResolution {
  viewId: EditorViewId;
  previewKind: PreviewKind;
  isEditableText: boolean;
  readAsBase64: boolean;
  alternates: readonly EditorViewId[];
}

export interface EditorViewDescriptor {
  id: EditorViewId;
  label: string;
}

const VIEW_LABELS: Record<EditorViewId, string> = {
  monacoCode: "Code Editor",
  monacoDiff: "Diff Editor",
  mediaImage: "Image Preview",
  svgPreview: "Image Preview",
  svgSource: "Source Editor",
  markdownPreview: "Markdown Preview",
  htmlWidget: "Interactive Preview",
  pdfPreview: "PDF Preview",
  officePreview: "Document Preview",
  mediaAudio: "Audio Preview",
  mediaVideo: "Video Preview",
  binaryFallback: "Binary File",
};

export function getEditorViewLabel(viewId: EditorViewId): string {
  return VIEW_LABELS[viewId];
}

export function getAlternateEditorViews(filePath: string): readonly EditorViewId[] {
  if (isSvgFile(filePath)) {
    return ["svgPreview", "svgSource"];
  }
  return [];
}

/**
 * Resolves the canonical editor view and IO loading strategy for a resource,
 * mirroring VS Code's editor resolver registry without custom per-component branches.
 */
export function resolveEditorContribution(
  filePath: string,
  options: {
    tabKind?: "file" | "diff";
    isBrainHtmlWidget?: boolean;
    overrideViewId?: EditorViewId;
  } = {},
): EditorResolution {
  const previewKind = detectPreviewKind(filePath);
  const alternates = options.tabKind === "diff" ? [] : getAlternateEditorViews(filePath);

  if (options.tabKind === "diff") {
    return {
      viewId: "monacoDiff",
      previewKind,
      isEditableText: false,
      readAsBase64: false,
      alternates: [],
    };
  }

  if (options.isBrainHtmlWidget) {
    return {
      viewId: "htmlWidget",
      previewKind,
      isEditableText: true,
      readAsBase64: false,
      alternates,
    };
  }

  if (isSvgFile(filePath)) {
    const viewId: EditorViewId =
      options.overrideViewId === "svgSource" ? "svgSource" : "svgPreview";
    return {
      viewId,
      previewKind,
      isEditableText: true,
      readAsBase64: false,
      alternates,
    };
  }

  switch (previewKind) {
    case "markdown":
      return { viewId: "markdownPreview", previewKind, isEditableText: true, readAsBase64: false, alternates };
    case "image":
      return { viewId: "mediaImage", previewKind, isEditableText: false, readAsBase64: true, alternates };
    case "pdf":
      return { viewId: "pdfPreview", previewKind, isEditableText: false, readAsBase64: true, alternates };
    case "audio":
      return { viewId: "mediaAudio", previewKind, isEditableText: false, readAsBase64: true, alternates };
    case "video":
      return { viewId: "mediaVideo", previewKind, isEditableText: false, readAsBase64: true, alternates };
    case "docx":
    case "pptx":
    case "sheet":
      return { viewId: "officePreview", previewKind, isEditableText: false, readAsBase64: true, alternates };
    case "binary":
      return { viewId: "binaryFallback", previewKind, isEditableText: false, readAsBase64: false, alternates };
    case "code":
    case "text":
    default:
      return { viewId: "monacoCode", previewKind, isEditableText: true, readAsBase64: false, alternates };
  }
}
