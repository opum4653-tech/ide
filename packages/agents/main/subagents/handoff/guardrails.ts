/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { InputGuardrail } from "@openai/agents-core";

const SECRET_RE = /\b(sk-[a-zA-Z0-9_-]{16,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16})\b/;

export const handoffSecretGuardrail: InputGuardrail = {
  name: "handoff-secret-guard",
  async execute({ input }) {
    const text = typeof input === "string" ? input : JSON.stringify(input);
    const hasSecret = SECRET_RE.test(text);
    return {
      tripwireTriggered: hasSecret,
      outputInfo: hasSecret ? { reason: "Blocked secret token from entering handoff context." } : { ok: true },
    };
  },
};
