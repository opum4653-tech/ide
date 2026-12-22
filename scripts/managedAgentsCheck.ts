/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import process from "node:process";
import {
  MANAGED_AGENTS_API_KEY_ENV,
  resolveManagedAgentsApiKey,
  verifyManagedAgents,
} from "../src/app/code/electronMain/host/agent/providers/managedAgents.ts";

async function main(): Promise<void> {
  if (!resolveManagedAgentsApiKey()) {
    console.error(`${MANAGED_AGENTS_API_KEY_ENV} is not set.`);
    process.exitCode = 1;
    return;
  }

  const result = await verifyManagedAgents();
  console.log(
    JSON.stringify(
      {
        ok: result.ok,
        baseURL: result.baseURL,
        model: result.model,
        environmentId: result.environmentId,
        agentId: result.agentId,
        sessionId: result.sessionId,
        firstTurn: result.firstTurn,
        ...(result.followUp ? { followUp: result.followUp } : {}),
        ...(result.error ? { error: result.error } : {}),
      },
      null,
      2,
    ),
  );
  if (!result.ok) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});