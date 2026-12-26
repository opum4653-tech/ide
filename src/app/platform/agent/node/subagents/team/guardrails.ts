/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InputGuardrail } from "@openai/agents-core";

export const teamBudgetGuardrail: InputGuardrail = {
  name: "team-budget-guard",
  async execute({ input }) {
    const text = typeof input === "string" ? input : JSON.stringify(input);
    const oversized = text.length > 50_000;
    return {
      tripwireTriggered: oversized,
      outputInfo: oversized ? { reason: "Team objective exceeds 50k character budget." } : { ok: true },
    };
  },
};
