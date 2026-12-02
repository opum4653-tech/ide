/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Editor } from "@tiptap/core";
import type { EditorSlashCommand } from "../lib/slashCommand";
import { DEFAULT_MERMAID_CODE } from "./mermaidBlock";

export interface SlashCommandEnv {

  requestImageUrl?: () => string | null | Promise<string | null>;
   
  tableSize?: { rows: number; cols: number };
   
  mermaidCode?: string;
}

export interface SlashRange {
  from: number;
  to: number;
}

export function applySlashCommand(
  editor: Editor,
  command: EditorSlashCommand,
  range: SlashRange,
  env: SlashCommandEnv = {},
): boolean {
  const chain = editor.chain().focus().deleteRange(range);
  switch (command.id) {
    case "h1":
      return chain.setHeading({ level: 1 }).run();
    case "h2":
      return chain.setHeading({ level: 2 }).run();
    case "h3":
      return chain.setHeading({ level: 3 }).run();
    case "bullet":
      return chain.toggleBulletList().run();
    case "ordered":
      return chain.toggleOrderedList().run();
    case "task":
      return chain.toggleTaskList().run();
    case "quote":
      return chain.toggleBlockquote().run();
    case "divider":
      return chain.setHorizontalRule().run();
    case "code":
      return chain.toggleCodeBlock().run();
    case "table": {
      const rows = env.tableSize?.rows ?? 3;
      const cols = env.tableSize?.cols ?? 3;
      return chain.insertTable({ rows, cols, withHeaderRow: true }).run();
    }
    case "mermaid":
      return chain
        .insertContent({
          type: "mermaidBlock",
          attrs: { code: env.mermaidCode ?? DEFAULT_MERMAID_CODE },
        })
        .run();
    case "math":
      return chain.insertContent({ type: "blockMath", attrs: { latex: "E = mc^2" } }).run();
    case "image": {
      const request = env.requestImageUrl;
      if (!request) return false;
      const resolved = request();
      if (resolved instanceof Promise) {
         
        void resolved.then((url) => {
          if (!url) return;
          editor.chain().focus().setImage({ src: url }).run();
        });
        return true;
      }
      if (!resolved) return false;
      return editor.chain().focus().setImage({ src: resolved }).run();
    }
    default:
      if (typeof command.run === "function") {
         
        chain.run();
        try {
          return command.run({ editor, range }) === false ? false : true;
        } catch {
           
          return true;
        }
      }
      return false;
  }
}

export function slashCommandNeedsEnv(
  command: EditorSlashCommand,
  env: SlashCommandEnv = {},
): boolean {
  return command.id === "image" && typeof env.requestImageUrl !== "function";
}
