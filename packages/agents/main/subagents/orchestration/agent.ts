/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Agent } from "@openai/agents-core";
import { orchestrationGuardrail } from "./guardrails";
import { OrchestrationTaskOutputSchema } from "./schema";

export const orchestrationAgent = new Agent({
  name: "orchestration",
  instructions:
    "You are the Orchestration Subagent. Decompose complex goals into non-cyclic steps, assign specialized subagents, and enforce verification gates.",
  inputGuardrails: [orchestrationGuardrail],
  outputType: OrchestrationTaskOutputSchema,
});
