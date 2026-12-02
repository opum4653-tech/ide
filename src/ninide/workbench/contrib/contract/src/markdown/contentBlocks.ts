/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import type { AgentEntry } from "@ninide/shared-types";

export type ContentBlock =
  | { id: string; kind: "text"; text: string }
  | { id: string; kind: "skill"; name: string }
  | { id: string; kind: "expert"; expert: AgentEntry }
  | { id: string; kind: "file"; path: string };

let seq = 0;
 
export function blockId(): string {
  seq += 1;
  return `blk_${Date.now().toString(36)}_${seq}`;
}

export const blocks = {
  text: (text = ""): ContentBlock => ({ id: blockId(), kind: "text", text }),
  skill: (name: string): ContentBlock => ({ id: blockId(), kind: "skill", name }),
  expert: (expert: AgentEntry): ContentBlock => ({ id: blockId(), kind: "expert", expert }),
  file: (path: string): ContentBlock => ({ id: blockId(), kind: "file", path }),
};

export function appendBlock(list: ContentBlock[], block: ContentBlock): ContentBlock[] {
  return [...list, block];
}

export function removeBlock(list: ContentBlock[], id: string): ContentBlock[] {
  return list.filter((b) => b.id !== id);
}

export function updateTextBlock(list: ContentBlock[], id: string, text: string): ContentBlock[] {
  return list.map((b) => (b.id === id && b.kind === "text" ? { ...b, text } : b));
}

export function moveBlock(list: ContentBlock[], from: number, to: number): ContentBlock[] {
  if (from < 0 || from >= list.length) return list;
  const clampedTo = Math.max(0, Math.min(to, list.length - 1));
  if (from === clampedTo) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(clampedTo, 0, moved);
  return next;
}

export function isSubmittable(list: ContentBlock[]): boolean {
  if (list.length === 0) return false;
  return list.some(
    (b) =>
      (b.kind === "text" && b.text.trim().length > 0) ||
      b.kind === "skill" ||
      b.kind === "expert" ||
      b.kind === "file",
  );
}

export function assemblePrompt(list: ContentBlock[]): string {
  const segs: string[] = [];
  const files: string[] = [];
  for (const b of list) {
    if (b.kind === "text") {
      const t = b.text.trim();
      if (t) segs.push(t);
    } else if (b.kind === "expert") {
      const body = b.expert.description?.trim() || b.expert.name;
      segs.push(localize("contract.blocks.expertRoleHeader", "[Role — {0}]\nRespond as this expert from now on.\n{1}", b.expert.name, body));
    } else if (b.kind === "skill") {
      segs.push(`skill://${b.name}`);
    } else if (b.kind === "file") {
      files.push(b.path);
    }
  }
  if (files.length > 0) {
    segs.push(localize("contract.blocks.relatedFiles", "Related files:") + "\n" + files.map((p) => `- ${p}`).join("\n"));
  }
  return segs.join("\n\n");
}

export function blockLabel(block: ContentBlock): string {
  switch (block.kind) {
    case "text":
      return block.text.trim().slice(0, 30) || localize("contract.blocks.emptyText", "(Empty text)");
    case "skill":
      return `@${block.name}`;
    case "expert":
      return `@${block.expert.name}`;
    case "file":
      return block.path.replace(/\\/g, "/").split("/").pop() ?? block.path;
  }
}
