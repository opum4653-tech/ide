/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InputGuardrail } from "@openai/agents-core";

const BLOCKED_PROTOCOL_RE = /\b(javascript|vbscript|file):/i;

export const browserInputGuardrail: InputGuardrail = {
  name: "browser-url-safety",
  async execute({ input }) {
    const text = typeof input === "string" ? input : JSON.stringify(input);
    const unsafe = BLOCKED_PROTOCOL_RE.test(text);
    return {
      tripwireTriggered: unsafe,
      outputInfo: unsafe ? { reason: "Blocked unsafe URL protocol in browser task input." } : { ok: true },
    };
  },
};
