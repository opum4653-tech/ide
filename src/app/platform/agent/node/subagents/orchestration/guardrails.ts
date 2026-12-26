/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InputGuardrail } from "@openai/agents-core";

export const orchestrationGuardrail: InputGuardrail = {
  name: "orchestration-objective-guard",
  async execute({ input }) {
    const text = typeof input === "string" ? input : JSON.stringify(input);
    const empty = text.trim().length === 0;
    return {
      tripwireTriggered: empty,
      outputInfo: empty ? { reason: "Orchestration objective cannot be empty." } : { ok: true },
    };
  },
};
