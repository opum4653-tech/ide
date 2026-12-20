/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ChatMessage } from "@app/ui-state/session-store";

export function buildPromptIndexMap(
  messages: readonly ChatMessage[],
  validPromptIndexes: ReadonlySet<number>,
): Map<string, number> {
  const map = new Map<string, number>();
  let userOrdinal = -1;
  for (const m of messages) {
    if (m.role === "user") {
      userOrdinal += 1;
      if (validPromptIndexes.has(userOrdinal)) map.set(m.id, userOrdinal);
      continue;
    }
     
    if (userOrdinal < 0) continue;
    if (validPromptIndexes.has(userOrdinal)) map.set(m.id, userOrdinal);
  }
  return map;
}

export function userTextForPromptIndex(
  messages: readonly ChatMessage[],
  promptIndex: number,
): string {
  let userOrdinal = -1;
  for (const m of messages) {
    if (m.role !== "user") continue;
    userOrdinal += 1;
    if (userOrdinal !== promptIndex) continue;
    return m.parts
      .filter((p) => p.kind === "text")
      .map((p) => p.text)
      .join("\n");
  }
  return "";
}
