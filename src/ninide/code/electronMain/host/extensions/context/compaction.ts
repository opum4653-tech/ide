/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export function registerSmartCompaction(pi: ExtensionAPI, baseCwd: string): void {
  pi.on("session_before_compact", async (event) => {
    const ev = event as { preparation?: { customInstructions?: string } };
    const workflowDir = join(baseCwd, ".ninide", "workflow");
    const fragments: string[] = [
      "Preserve in structured form: (1) primary user objective & explicit acceptance criteria, (2) exact file paths edited or verified, (3) unresolved compiler/test failures and exact error messages, (4) active design decisions and pinned constraints.",
    ];
    for (const file of ["planMeta.json", "tasks.json", "pins.json"]) {
      const p = join(workflowDir, file);
      if (!existsSync(p)) continue;
      const body = await readFile(p, "utf8").catch(() => "");
      if (body.trim()) fragments.push(`[${file}]\n${body.slice(0, 1500)}`);
    }
    if (ev.preparation) {
      const existing = ev.preparation.customInstructions ? `${ev.preparation.customInstructions}\n\n` : "";
      ev.preparation.customInstructions = `${existing}${fragments.join("\n\n")}`;
    }
    return undefined;
  });
}
