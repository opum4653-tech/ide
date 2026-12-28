/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { Markdown } from "../components/Markdown";
export { MarkdownInlineCode } from "../components/MarkdownInlineCode";
export { MarkdownPre } from "../components/MarkdownPre";
export { MarkdownCards, parseMarkdownCardsPayload } from "../components/MarkdownCards";
export type { MarkdownCardItem, MarkdownCardGroup, MarkdownCardsPayload } from "../components/MarkdownCards";
export { MarkdownWidget, MarkdownEmbedFrame } from "../components/MarkdownWidget";
export type { MarkdownWidgetProps } from "../components/MarkdownWidget";
export { MarkdownPreMermaid } from "../components/MarkdownPreMermaid";
export { CodeBlockActions } from "../components/CodeBlockActions";
export type { MarkdownProps } from "../components/Markdown";
export type {
  MarkdownConfig,
  MarkdownTheme,
  PathType,
  PathClickHandler,
  CodeBlockAction,
} from "./types";
export { preprocessMarkdown } from "./preprocess";
export {
  extractClosedFencedContents,
  extractClosedMermaidContents,
  extractClosedWidgetContents,
  splitStreamingMarkdownBlocks,
} from "./streamingBlocks";
export {
  LanguageUtil,
  formatLanguageDisplayName,
  resolveLanguageIconSpec,
  isShellLanguage,
} from "../components/utils/languageUtil";
export type { LanguageIconSpec } from "../components/utils/languageUtil";
