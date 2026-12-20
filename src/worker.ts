/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { bootstrapESM } from "./bootstrapEsm";
import { bootstrapNode } from "./bootstrapNode";

async function startupWorker(): Promise<void> {
  process.env.APP_AGENT_WORKER = "1";
  bootstrapNode("agent-worker");
  await bootstrapESM();
  await import("./app/code/electronMain/agentSlot/workerEntry");
}

void startupWorker();
