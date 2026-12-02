/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";

const MAX_IDENTICAL_REPEATS = 3;

export function registerLoopBreaker(pi: ExtensionAPI): void {
  const counts = new Map<string, number>();

  pi.on("agent_start", () => {
    counts.clear();
  });

  pi.on("tool_call", (event) => {
    const raw = JSON.stringify({ toolName: event.toolName, input: event.input ?? {} });
    const sig = createHash("sha1").update(raw).digest("hex");
    const nextCount = (counts.get(sig) ?? 0) + 1;
    counts.set(sig, nextCount);
    if (nextCount > MAX_IDENTICAL_REPEATS) {
      return {
        block: true,
        reason: `[loopBreaker] Tool '${event.toolName}' was called ${nextCount} times with identical arguments. Inspect the prior output, read the file directly, or try a different approach.`,
      };
    }
    return undefined;
  });
}
