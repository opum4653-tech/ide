/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseFrontmatter as piParseFrontmatter, stripFrontmatter as piStripFrontmatter } from "@earendil-works/pi-coding-agent";
import { generateDiffString as piGenerateDiffString, generateUnifiedPatch as piGenerateUnifiedPatch } from "@earendil-works/pi-coding-agent";
import {
  truncateHead as piTruncateHead,
  truncateTail as piTruncateTail,
  truncateLine as piTruncateLine,
  formatSize as piFormatSize,
  type TruncationResult,
} from "@earendil-works/pi-coding-agent";

export interface TruncateOptions {
  maxLines?: number;
  maxBytes?: number;
}

export function parseFrontmatter<T extends Record<string, unknown> = Record<string, unknown>>(
  content: string,
): { frontmatter: T; body: string } {
  return piParseFrontmatter<T>(content);
}

export function stripFrontmatter(content: string): string {
  return piStripFrontmatter(content);
}

export function truncateHead(content: string, opts?: TruncateOptions): string {
  const result: TruncationResult = piTruncateHead(content, opts);
  return result.content;
}

export function truncateTail(content: string, opts?: TruncateOptions): string {
  const result: TruncationResult = piTruncateTail(content, opts);
  return result.content;
}

export function truncateLine(line: string, maxChars?: number): string {
  const result = piTruncateLine(line, maxChars);
  return result.text;
}

export function generateDiffString(
  oldStr: string,
  newStr: string,
  contextLines?: number,
): { diff: string; firstChangedLine: number | undefined } {
  return piGenerateDiffString(oldStr, newStr, contextLines);
}

export function generateUnifiedPatch(
  path: string,
  oldStr: string,
  newStr: string,
  contextLines?: number,
): string {
  return piGenerateUnifiedPatch(path, oldStr, newStr, contextLines);
}

export function formatSize(bytes: number): string {
  return piFormatSize(bytes);
}
