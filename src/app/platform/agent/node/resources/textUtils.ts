/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseFrontmatter as ninsorAgentParseFrontmatter, stripFrontmatter as ninsorAgentStripFrontmatter } from "@earendil-works/pi-coding-agent";
import { generateDiffString as ninsorAgentGenerateDiffString, generateUnifiedPatch as ninsorAgentGenerateUnifiedPatch } from "@earendil-works/pi-coding-agent";
import {
  truncateHead as ninsorAgentTruncateHead,
  truncateTail as ninsorAgentTruncateTail,
  truncateLine as ninsorAgentTruncateLine,
  formatSize as ninsorAgentFormatSize,
  type TruncationResult,
} from "@earendil-works/pi-coding-agent";

export interface TruncateOptions {
  maxLines?: number;
  maxBytes?: number;
}

export function parseFrontmatter<T extends Record<string, unknown> = Record<string, unknown>>(
  content: string,
): { frontmatter: T; body: string } {
  return ninsorAgentParseFrontmatter<T>(content);
}

export function stripFrontmatter(content: string): string {
  return ninsorAgentStripFrontmatter(content);
}

export function truncateHead(content: string, opts?: TruncateOptions): string {
  const result: TruncationResult = ninsorAgentTruncateHead(content, opts);
  return result.content;
}

export function truncateTail(content: string, opts?: TruncateOptions): string {
  const result: TruncationResult = ninsorAgentTruncateTail(content, opts);
  return result.content;
}

export function truncateLine(line: string, maxChars?: number): string {
  const result = ninsorAgentTruncateLine(line, maxChars);
  return result.text;
}

export function generateDiffString(
  oldStr: string,
  newStr: string,
  contextLines?: number,
): { diff: string; firstChangedLine: number | undefined } {
  return ninsorAgentGenerateDiffString(oldStr, newStr, contextLines);
}

export function generateUnifiedPatch(
  path: string,
  oldStr: string,
  newStr: string,
  contextLines?: number,
): string {
  return ninsorAgentGenerateUnifiedPatch(path, oldStr, newStr, contextLines);
}

export function formatSize(bytes: number): string {
  return ninsorAgentFormatSize(bytes);
}
