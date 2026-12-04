/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentSession } from "@earendil-works/pi-coding-agent";

export interface PublicQueueItem {
  itemId: string;
  mode: "queue" | "steer";
  content: Array<{ type: "text"; text: string } | { type: "image"; mediaType: string; data?: string; name?: string }>;
}

export function publicQueueItems(activeSession: AgentSession | null): readonly PublicQueueItem[] {
  if (!activeSession) return [];
  const items: PublicQueueItem[] = [];
  for (const text of activeSession.getSteeringMessages()) {
    items.push({ itemId: `steer:${text}`, mode: "steer", content: [{ type: "text", text }] });
  }
  for (const text of activeSession.getFollowUpMessages()) {
    items.push({ itemId: `queue:${text}`, mode: "queue", content: [{ type: "text", text }] });
  }
  return items;
}
