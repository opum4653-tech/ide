/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Agent } from "@openai/agents-core";
import { browserInputGuardrail } from "./guardrails";
import { BrowserTaskOutputSchema } from "./schema";

export const browserAgent = new Agent({
  name: "browser",
  instructions:
    "You are the Browser Subagent. Navigate live web pages, inspect UI state, verify outcomes, and return concise structured results. Never bypass CAPTCHAs or anti-bot gates.",
  inputGuardrails: [browserInputGuardrail],
  outputType: BrowserTaskOutputSchema,
});
