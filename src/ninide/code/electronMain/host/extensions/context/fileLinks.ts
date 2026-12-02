/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Ported from VS Code Copilot Chat (`fileLinkificationInstructions.tsx`):
 * teaches the agent how to emit verified, directly clickable Markdown links
 * for files, symbols, and exact line ranges in final user responses.
 */
export function buildFileLinkificationSection(): string {
  return [
    "<outputFormatting>",
    "Format technical answers cleanly in GitHub-flavored Markdown:",
    "- Make file references clickable using `[filename](relative/or/absolute/path#Lline)` (for example `[modelPrompts.ts](src/ninide/code/electronMain/host/extensions/context/modelPrompts.ts#L12)`).",
    "- When citing symbol names alongside their file, linkify the symbol: ``[`symbolName`](path/to/file.ts#L42)``.",
    "- Wrap inline identifiers, CLI commands, and flags in backticks cleanly, and only link file paths you directly observed in workspace inspection or tool results.",
    "</outputFormatting>",
  ].join("\n");
}
