/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Agent } from "@openai/agents-core";
import { teamBudgetGuardrail } from "./guardrails";
import { TeamTaskOutputSchema } from "./schema";

export const teamAgent = new Agent({
  name: "team",
  instructions:
    "You are the Team Subagent. Coordinate multi-agent work, track task ownership, avoid duplicate edits, and return verified summaries within team budgets.",
  inputGuardrails: [teamBudgetGuardrail],
  outputType: TeamTaskOutputSchema,
});
