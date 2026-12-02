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
  { id: "h1", title: "一级标题", description: "章节大标题", aliases: ["h1", "title", "biaoti"], kind: "heading", icon: "H₁", group: "基础块" },
  { id: "h2", title: "二级标题", description: "小节标题", aliases: ["h2", "subtitle"], kind: "heading", icon: "H₂", group: "基础块" },
  { id: "h3", title: "三级标题", description: "更小的层级", aliases: ["h3"], kind: "heading", icon: "H₃", group: "基础块" },
  { id: "bullet", title: "无序列表", description: "圆点列表", aliases: ["ul", "bullet", "list"], kind: "list", icon: "•", group: "基础块" },
  { id: "ordered", title: "有序列表", description: "编号列表", aliases: ["ol", "ordered", "number"], kind: "list", icon: "1.", group: "基础块" },
  { id: "task", title: "任务列表", description: "可勾选待办", aliases: ["todo", "task", "check"], kind: "list", icon: "Task", group: "基础块" },
  { id: "quote", title: "引用", description: "引用块", aliases: ["quote", "blockquote"], kind: "block", icon: "❝", group: "基础块" },
  { id: "divider", title: "分隔线", description: "水平分隔", aliases: ["hr", "divider", "line"], kind: "insert", icon: "―", group: "基础块" },
  { id: "code", title: "代码块", description: "等宽代码块", aliases: ["code", "fence"], kind: "block", icon: "{ }", group: "技术块" },
  { id: "table", title: "表格", description: "3×3 可编辑表格", aliases: ["table", "grid"], kind: "insert", icon: "▦", group: "技术块" },
  { id: "mermaid", title: "Mermaid 图表", description: "流程图 / 时序图", aliases: ["mermaid", "diagram", "flow"], kind: "insert", icon: "◇", group: "技术块" },
  { id: "math", title: "数学公式", description: "块级 KaTeX 公式", aliases: ["math", "katex", "formula", "gongshi"], kind: "insert", icon: "∑", group: "技术块" },
  { id: "image", title: "图片", description: "按 URL 插入图片", aliases: ["image", "img", "picture"], kind: "media", icon: "▣", group: "媒体" },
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
  fallbackGroup = "插件",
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
