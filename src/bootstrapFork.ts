/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/bootstrap-fork.ts for NinIDE.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { bootstrapNode } from "./bootstrapNode";

export function bootstrapFork(workerName = "fork"): void {
  bootstrapNode(workerName);
  process.on("uncaughtException", (error) => {
    console.error(`[ninide-${workerName}] uncaught exception:`, error);
  });
}

export async function runForkedWorker(workerName: string, entry: () => Promise<void> | void): Promise<void> {
  bootstrapFork(workerName);
  await entry();
}
