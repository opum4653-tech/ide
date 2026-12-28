/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import * as textUtils from "../../../../platform/agent/node/resources/textUtils";
import * as imageUtils from "../../../../platform/agent/node/resources/imageUtils";
import * as skillUtils from "../../../../platform/agent/node/resources/skillUtils";

export { textUtils, imageUtils, skillUtils };

export function registerNinsorBridgeIpc(): void {
   
  ipcMain.handle("pi-bridge-text:parse-frontmatter", async (_e, args: { content: string }) => {
    return textUtils.parseFrontmatter(args.content);
  });
  ipcMain.handle("pi-bridge-text:strip-frontmatter", async (_e, args: { content: string }) => {
    return textUtils.stripFrontmatter(args.content);
  });
  ipcMain.handle(
    "pi-bridge-text:truncate-head",
    async (_e, args: { content: string; maxLines?: number; maxBytes?: number }) =>
      textUtils.truncateHead(args.content, { maxLines: args.maxLines, maxBytes: args.maxBytes }),
  );
  ipcMain.handle(
    "pi-bridge-text:truncate-tail",
    async (_e, args: { content: string; maxLines?: number; maxBytes?: number }) =>
      textUtils.truncateTail(args.content, { maxLines: args.maxLines, maxBytes: args.maxBytes }),
  );
  ipcMain.handle(
    "pi-bridge-text:truncate-line",
    async (_e, args: { content: string; maxChars?: number }) =>
      textUtils.truncateLine(args.content, args.maxChars),
  );
  ipcMain.handle(
    "pi-bridge-text:generate-diff",
    async (_e, args: { oldStr: string; newStr: string; contextLines?: number }) =>
      textUtils.generateDiffString(args.oldStr, args.newStr, args.contextLines),
  );
  ipcMain.handle(
    "pi-bridge-text:generate-patch",
    async (_e, args: { path: string; oldStr: string; newStr: string; contextLines?: number }) =>
      textUtils.generateUnifiedPatch(args.path, args.oldStr, args.newStr, args.contextLines),
  );

  ipcMain.handle(
    "pi-bridge-image:detect-mime",
    async (_e, args: { filePath: string }) => imageUtils.detectSupportedImageMimeTypeFromFile(args.filePath),
  );
  ipcMain.handle(
    "pi-bridge-image:resize",
    async (
      _e,
      args: { bytes: number[]; mimeType: string; maxWidth?: number; maxHeight?: number; maxBytes?: number; jpegQuality?: number },
    ) => {
       
      const u8 = Uint8Array.from(args.bytes);
      return imageUtils.resizeImage(u8, args.mimeType, {
        maxWidth: args.maxWidth,
        maxHeight: args.maxHeight,
        maxBytes: args.maxBytes,
        jpegQuality: args.jpegQuality,
      });
    },
  );
  ipcMain.handle(
    "pi-bridge-image:resize-file",
    async (
      _e,
      args: { filePath: string; maxWidth?: number; maxHeight?: number; maxBytes?: number; jpegQuality?: number },
    ) => imageUtils.readAndResizeImage(args.filePath, {
      maxWidth: args.maxWidth,
      maxHeight: args.maxHeight,
      maxBytes: args.maxBytes,
      jpegQuality: args.jpegQuality,
    }),
  );
  ipcMain.handle(
    "pi-bridge-image:convert-to-png",
    async (_e, args: { base64Data: string; mimeType: string }) =>
      imageUtils.convertToPng(args.base64Data, args.mimeType),
  );

  ipcMain.handle(
    "pi-bridge-skills:load",
    async (_e, args?: { cwd?: string; agentDir?: string; skillPaths?: string[]; includeDefaults?: boolean }) =>
      skillUtils.loadSkills(args),
  );
  ipcMain.handle(
    "pi-bridge-skills:load-from-dir",
    async (_e, args: { dir: string; source: string }) => skillUtils.loadSkillsFromDir(args),
  );
  ipcMain.handle(
    "pi-bridge-skills:format-for-prompt",
    async (_e, args: { skills: skillUtils.Skill[]; fileReadTool?: "read" | "bash" }) =>
      skillUtils.formatSkillsForPrompt(args.skills, args.fileReadTool ?? "read"),
  );
}
