/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Agent } from "@openai/agents-core";
import { executionSafetyGuardrail } from "./guardrails";
import { ExecutionTaskOutputSchema } from "./schema";

export const executionAgent = new Agent({
  name: "execution",
  instructions:
    "You are the Execution Subagent. Execute scoped build, test, and verification commands inside the active workspace root, report exact exit codes and evidence, and never run destructive root-level commands.",
  inputGuardrails: [executionSafetyGuardrail],
  outputType: ExecutionTaskOutputSchema,
});
