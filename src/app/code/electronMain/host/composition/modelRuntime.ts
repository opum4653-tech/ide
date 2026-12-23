/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";

import { ModelRuntime } from "@earendil-works/pi-coding-agent";

import { type AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";
import { piHome } from "../../../../../../packages/agents/main/src/core/hostPaths";
import { installModelConfig, syncProviderRuntimeAuthAndEnv } from "../providers";
import { hydrateCachedServerCatalog, installServerCatalog, syncServerModelsCatalog } from "../providers/serverCatalog";

export async function bootstrapModelRuntime(
  state: AgentHostState,
): Promise<ModelRuntime> {
  const modelRuntime = await ModelRuntime.create({
    authPath: join(piHome(), "auth.json"),
    modelsPath: join(piHome(), "models.json"),
    refreshOnCreate: false,
  });
  state.modelRuntime = modelRuntime;
  state.providerRegistry.clear();

  installModelConfig({ state, piHome });
  await syncProviderRuntimeAuthAndEnv();

  installServerCatalog({ state, piHome });
  await hydrateCachedServerCatalog(modelRuntime);
  void syncServerModelsCatalog().catch((error) => {
    console.warn("[app] background server model catalog sync failed", error);
  });

  return modelRuntime;
}
