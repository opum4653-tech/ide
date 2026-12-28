/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode, MouseEvent } from "react";

export type MarkdownTheme = "legacy" | "loose" | "reasoning";

export type PathType = "file" | "directory" | "symbol" | "unknown";

export type CodeBlockAction = {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  onClick: (code: string, language: string) => void;
  condition?: (code: string, language: string) => boolean;

  variant?: "default" | "primary";

  disabled?: boolean | ((code: string, language: string) => boolean);
};

export type PathClickHandler = {
  onPathClick: (
    path: string,
    type: PathType,
    range?: { start: number; end?: number },
  ) => void;
};

export type MarkdownConfig = {
   
  cwd?: string;
  requestId?: string;
  pathClickHandler?: PathClickHandler;
  resolveCode?: (
    requestId: string,
    code: string,
    paths?: string[],
  ) => Promise<PathType>;
  openCodeLink?: (requestId: string, code: string, type: PathType) => void;
  renderInlineCodePathIcon?: (info: {
    code: string;
    purePath: string;
    type: PathType;
  }) => ReactNode;

  onCodeBlockAction?: (
    action: string,
    code: string,
    language: string,
    requestId?: string,
  ) => void;
  codeBlockActions?: CodeBlockAction[];
  imageUrlResolver?: (src: string) => string;
  imageUrlResolverAsync?: (src: string) => Promise<string | null | undefined>;
  onImageResolveError?: (error: unknown, info: { src: string }) => void;
  customUrlSchemes?: Array<{
    scheme: string;
    linkifyValidate?: (text: string, pos: number) => number;
  }>;
  onLinkClick?: (info: {
    href: string;
    title?: string | null;
    children: ReactNode;
    event: MouseEvent<HTMLAnchorElement>;
  }) => boolean | void;
  onDownloadMermaid?: (svg: string, code: string) => void;
  onPreviewMermaid?: (svg: string, code: string) => void;
  resolveArtifactHtml?: (src: string) => Promise<string | null>;
  expandThreshold?: number;
};

export type MarkdownProps = {
  children: string;
   
  complete?: boolean;
  /** Render as a standalone GitHub-style Markdown document (enables raw sanitized HTML, heading slugs, and GFM line-wrapping). */
  documentMode?: boolean;
  markdownTheme?: MarkdownTheme;
  config?: MarkdownConfig;
   
  theme?: "light" | "dark";
};
