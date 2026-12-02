/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/main.ts for NinIDE.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { bootstrapESM } from "./bootstrapEsm";
import { bootstrapNode } from "./bootstrapNode";

async function startupMain(): Promise<void> {
  bootstrapNode("main");
  await bootstrapESM();
  await import("./ninide/code/electronMain/index");
}

void startupMain().catch((error) => {
  console.error("[ninide-main] fatal startup error:", error);
  process.exit(1);
});
