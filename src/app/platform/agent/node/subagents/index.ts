/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { browserAgent } from "./browser/agent";
export { computerUseAgent } from "./computerUse/agent";
export { searchAgent } from "./search/agent";
export { executionAgent } from "./execution/agent";
export { teamAgent } from "./team/agent";
export { orchestrationAgent } from "./orchestration/agent";
export { handoffAgent } from "./handoff/agent";

import { browserAgent } from "./browser/agent";
import { computerUseAgent } from "./computerUse/agent";
import { searchAgent } from "./search/agent";
import { executionAgent } from "./execution/agent";
import { teamAgent } from "./team/agent";
import { orchestrationAgent } from "./orchestration/agent";
import { handoffAgent } from "./handoff/agent";

export const SUBAGENT_REGISTRY = {
  browser: browserAgent,
  computerUse: computerUseAgent,
  search: searchAgent,
  execution: executionAgent,
  team: teamAgent,
  orchestration: orchestrationAgent,
  handoff: handoffAgent,
} as const;

export type SubagentName = keyof typeof SUBAGENT_REGISTRY;
