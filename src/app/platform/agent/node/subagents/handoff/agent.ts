/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Agent } from "@openai/agents-core";
import { handoffSecretGuardrail } from "./guardrails";
import { HandoffTaskOutputSchema } from "./schema";

export const handoffAgent = new Agent({
  name: "handoff",
  instructions:
    "You are the Handoff Subagent. Compact and transfer session context accurately while preserving exact file paths, decisions, and open items. Never include secrets.",
  inputGuardrails: [handoffSecretGuardrail],
  outputType: HandoffTaskOutputSchema,
});
