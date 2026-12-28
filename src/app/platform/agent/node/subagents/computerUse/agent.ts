/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Agent } from "@openai/agents-core";

export const computerUseAgent = new Agent({
  name: "computerUse",
  instructions:
    "You are the Universal Computer Use Subagent. Observe live desktop state (UIA + resized screenshots + OCR fallback), execute one verified atomic action per step, protect sensitive inputs, and yield immediately on user takeover or emergency stop.",
});
