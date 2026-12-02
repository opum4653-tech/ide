/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Editor } from "@tiptap/core";

export type SlashCommandKind =
  | "heading"
  | "list"
  | "block"
  | "insert"
  | "media";

export interface EditorSlashCommand {
   
  id: string;
   
  title: string;
   
  description?: string;
   
  aliases?: string[];
  kind: SlashCommandKind;
   
  icon: string;
   
  group: string;

  run?: EditorSlashCommandRun;
}

export interface EditorSlashCommandRunContext {
  editor: Editor;
  range: { from: number; to: number };
}

export type EditorSlashCommandRun = (ctx: EditorSlashCommandRunContext) => void | boolean;

export interface EditorSlashCommandContribution {
  id: string;
  title: string;
  description?: string;
  aliases?: string[];
  icon?: string;
  group?: string;
  kind?: SlashCommandKind;
  run: EditorSlashCommandRun;
}

export const DEFAULT_SLASH_COMMANDS: readonly EditorSlashCommand[] = [
  { id: "h1", title: "Heading 1", description: "Top-level section heading", aliases: ["h1", "title", "heading1"], kind: "heading", icon: "H₁", group: "Basic Blocks" },
  { id: "h2", title: "Heading 2", description: "Subsection heading", aliases: ["h2", "subtitle", "heading2"], kind: "heading", icon: "H₂", group: "Basic Blocks" },
  { id: "h3", title: "Heading 3", description: "Minor heading", aliases: ["h3", "heading3"], kind: "heading", icon: "H₃", group: "Basic Blocks" },
  { id: "bullet", title: "Bulleted List", description: "Unordered bullet list", aliases: ["ul", "bullet", "list"], kind: "list", icon: "•", group: "Basic Blocks" },
  { id: "ordered", title: "Numbered List", description: "Ordered numbered list", aliases: ["ol", "ordered", "number"], kind: "list", icon: "1.", group: "Basic Blocks" },
  { id: "task", title: "Task List", description: "Checkable to-do items", aliases: ["todo", "task", "check"], kind: "list", icon: "Task", group: "Basic Blocks" },
  { id: "quote", title: "Quote", description: "Blockquote", aliases: ["quote", "blockquote"], kind: "block", icon: "❝", group: "Basic Blocks" },
  { id: "divider", title: "Divider", description: "Horizontal rule", aliases: ["hr", "divider", "line"], kind: "insert", icon: "―", group: "Basic Blocks" },
  { id: "code", title: "Code Block", description: "Monospace code block", aliases: ["code", "fence"], kind: "block", icon: "{ }", group: "Technical Blocks" },
  { id: "table", title: "Table", description: "Editable 3×3 table", aliases: ["table", "grid"], kind: "insert", icon: "▦", group: "Technical Blocks" },
  { id: "mermaid", title: "Mermaid Diagram", description: "Flowchart / sequence diagram", aliases: ["mermaid", "diagram", "flow"], kind: "insert", icon: "◇", group: "Technical Blocks" },
  { id: "math", title: "Math Formula", description: "Block KaTeX equation", aliases: ["math", "katex", "formula", "equation"], kind: "insert", icon: "∑", group: "Technical Blocks" },
  { id: "image", title: "Image", description: "Insert image by URL", aliases: ["image", "img", "picture"], kind: "media", icon: "▣", group: "Media" },
];

export interface SlashTrigger {
   
  from: number;
   
  to: number;
   
  query: string;
}

export function detectSlashTrigger(textBeforeCursor: string): SlashTrigger | null {
  const match = /(^|[\s\n])\/(\S*)$/.exec(textBeforeCursor);
  if (!match) return null;
  const query = match[2];
  const from = textBeforeCursor.length - query.length - 1;
  return { from, to: textBeforeCursor.length, query };
}

export function filterSlashCommands(
  commands: readonly EditorSlashCommand[],
  query: string,
): EditorSlashCommand[] {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return [...commands];

  const scored: Array<{ command: EditorSlashCommand; score: number }> = [];
  for (const command of commands) {
    const id = command.id.toLowerCase();
    const title = command.title.toLowerCase();
    const description = (command.description ?? "").toLowerCase();
    const aliases = (command.aliases ?? []).map((alias) => alias.toLowerCase());
    let score = 0;
    if (id === q) score = 100;
    else if (id.startsWith(q)) score = 80;
    else if (aliases.some((alias) => alias === q)) score = 70;
    else if (aliases.some((alias) => alias.startsWith(q))) score = 60;
    else if (title.includes(q)) score = 50;
    else if (description.includes(q)) score = 30;
    if (score > 0) scored.push({ command, score });
  }
  return scored
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.score - a.entry.score || a.index - b.index)
    .map(({ entry }) => entry.command);
}

export function mergeSlashCommandContributions(
  base: readonly EditorSlashCommand[],
  contributions: readonly (EditorSlashCommandContribution | undefined | null)[] | undefined,
  fallbackGroup = "Plugins",
): EditorSlashCommand[] {
  const merged = [...base];
  if (!contributions || contributions.length === 0) return merged;
  const seen = new Set(base.map((command) => command.id));
  for (const contribution of contributions) {
    if (!contribution || typeof contribution !== "object") continue;
    const { id, title, run } = contribution;
    if (typeof id !== "string" || id.length === 0) continue;
    if (typeof title !== "string" || title.length === 0) continue;
    if (typeof run !== "function") continue;
    if (seen.has(id)) continue;
    seen.add(id);
    merged.push({
      id,
      title,
      description: contribution.description,
      aliases: contribution.aliases,
      kind: contribution.kind ?? "insert",
      icon: contribution.icon ?? "◆",
      group: contribution.group ?? fallbackGroup,
      run,
    });
  }
  return merged;
}

export function groupSlashCommands(
  commands: readonly EditorSlashCommand[],
): Array<{ group: string; commands: EditorSlashCommand[] }> {
  const groups = new Map<string, EditorSlashCommand[]>();
  for (const command of commands) {
    const bucket = groups.get(command.group);
    if (bucket) bucket.push(command);
    else groups.set(command.group, [command]);
  }
  return Array.from(groups, ([group, items]) => ({ group, commands: items }));
}

export function moveSlashSelection(
  current: number,
  delta: number,
  length: number,
): number {
  if (length <= 0) return 0;
  const next = (current + delta) % length;
  return next < 0 ? next + length : next;
}
