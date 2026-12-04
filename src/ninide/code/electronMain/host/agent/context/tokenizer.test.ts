/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { countTokens, packPrioritySections } from "./tokenizer";

describe("tokenizer & priority prompt budgeter (Phase B)", () => {
  it("estimates subword token counts accurately for code and prose", () => {
    expect(countTokens("")).toBe(0);
    const codeTokens = countTokens("export function getTerminalOutput(id: string): Promise<void> {}");
    expect(codeTokens).toBeGreaterThanOrEqual(12);
    expect(codeTokens).toBeLessThanOrEqual(26);
  });

  it("packs sections by descending priority and drops lower-priority overflow", () => {
    const packed = packPrioritySections(
      [
        { id: "sys", priority: 100, content: "System instructions.", required: true },
        { id: "recent", priority: 80, content: "Recent user prompt." },
        { id: "extra", priority: 10, content: "word ".repeat(200) },
      ],
      40,
    );
    expect(packed.included.map((s) => s.id)).toEqual(["sys", "recent"]);
    expect(packed.dropped).toEqual(["extra"]);
    expect(packed.totalTokens).toBeLessThanOrEqual(40);
  });
});
