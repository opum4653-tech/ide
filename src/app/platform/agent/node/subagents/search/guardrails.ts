/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InputGuardrail } from "@openai/agents-core";

export const searchReadOnlyGuardrail: InputGuardrail = {
  name: "search-readonly-guard",
  async execute({ input }) {
    const text = typeof input === "string" ? input : JSON.stringify(input);
    const empty = text.trim().length === 0;
    return {
      tripwireTriggered: empty,
      outputInfo: empty ? { reason: "Search query cannot be empty." } : { ok: true },
    };
  },
};
