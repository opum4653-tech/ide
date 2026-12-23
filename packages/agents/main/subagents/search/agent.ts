/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Agent } from "@openai/agents-core";
import { searchReadOnlyGuardrail } from "./guardrails";
import { SearchTaskOutputSchema } from "./schema";

export const searchAgent = new Agent({
  name: "search",
  instructions:
    "You are the Search Subagent. Perform fast read-only codebase and documentation reconnaissance. Return exact file paths, line numbers, and concise evidence without modifying files.",
  inputGuardrails: [searchReadOnlyGuardrail],
  outputType: SearchTaskOutputSchema,
});
