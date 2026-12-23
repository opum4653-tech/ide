/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InputGuardrail } from "@openai/agents-core";

const DESTRUCTIVE_RE = /\b(rm\s+-rf\s+\/|format\s+[a-z]:|del\s+\/s\s+\/q\s+[a-z]:\\)/i;

export const executionSafetyGuardrail: InputGuardrail = {
  name: "execution-command-safety",
  async execute({ input }) {
    const text = typeof input === "string" ? input : JSON.stringify(input);
    const blocked = DESTRUCTIVE_RE.test(text);
    return {
      tripwireTriggered: blocked,
      outputInfo: blocked ? { reason: "Blocked destructive root-level command." } : { ok: true },
    };
  },
};
