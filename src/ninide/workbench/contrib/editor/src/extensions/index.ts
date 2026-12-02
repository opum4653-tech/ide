/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { StarterKit } from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { Highlight } from "@tiptap/extension-highlight";
import { Image } from "@tiptap/extension-image";
import { Link } from "@tiptap/extension-link";
import { Placeholder } from "@tiptap/extension-placeholder";
import { TextAlign } from "@tiptap/extension-text-align";
import { Underline } from "@tiptap/extension-underline";
import { Mathematics } from "@tiptap/extension-mathematics";
import { createLowlight, common } from "lowlight";
import { CodeHighlight } from "./codeHighlight";
import type { Extensions } from "@tiptap/core";
import { MermaidBlock } from "./mermaidBlock";
import {
  createSlashCommandExtension,
  type SlashCommandExtensionOptions,
} from "./slashCommand";
import {
  createMentionExtensions,
  type MentionExtensionOptions,
} from "./mentionSuggestion";

let lowlightInstance: ReturnType<typeof createLowlight> | null = null;

export function getLowlight(): ReturnType<typeof createLowlight> {
  if (!lowlightInstance) lowlightInstance = createLowlight(common);
  return lowlightInstance;
}

export interface BuildEditorExtensionsOptions {
  placeholder?: string;
   
  codeHighlight?: boolean;
   
  table?: { rows: number; cols: number } | false;
   
  allowImages?: boolean;
   
  math?: boolean;
   
  mermaid?: boolean;
   
  slashCommands?: SlashCommandExtensionOptions | false;
   
  mention?: MentionExtensionOptions;
   
  extra?: Extensions;
}

export function buildEditorExtensions(
  options: BuildEditorExtensionsOptions = {},
): Extensions {
  const {
    placeholder,
    codeHighlight = true,
    table = { rows: 3, cols: 3 },
    allowImages = false,
    math = true,
    mermaid = true,
    slashCommands,
    mention,
    extra,
  } = options;

  const extensions: Extensions = [
    StarterKit.configure({
      link: false,
      underline: false,
      heading: { levels: [1, 2, 3, 4, 5, 6] },
    }),
    Underline,
    Link.configure({ openOnClick: false, autolink: true, linkOnPaste: true }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Highlight.configure({ multicolor: false }),
  ];

  if (codeHighlight) {
    extensions.push(CodeHighlight.configure({ lowlight: getLowlight() }));
  }
  if (table !== false) {
    extensions.push(Table.configure({ resizable: true }), TableRow, TableHeader, TableCell);
  }
  extensions.push(TaskList, TaskItem.configure({ nested: true }));
  if (allowImages) extensions.push(Image.configure({ inline: false, allowBase64: true }));
  if (math) extensions.push(Mathematics);
  if (mermaid) extensions.push(MermaidBlock);
  if (placeholder) {
    extensions.push(Placeholder.configure({ placeholder }));
  }
  if (slashCommands !== false) {
    extensions.push(createSlashCommandExtension(slashCommands ?? {}));
  }
  if (mention) {
    extensions.push(...createMentionExtensions(mention));
  }
  if (extra) extensions.push(...extra);

  return extensions;
}
