/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's .
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { bootstrapNode } from "./bootstrapNode";

export function bootstrapFork(workerName = "fork"): void {
  bootstrapNode(workerName);
  process.on("uncaughtException", (error) => {
    console.error(`[app-${workerName}] uncaught exception:`, error);
  });
}

export async function runForkedWorker(workerName: string, entry: () => Promise<void> | void): Promise<void> {
  bootstrapFork(workerName);
  await entry();
}
