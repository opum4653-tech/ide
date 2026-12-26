/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";

import { ModelRuntime } from "@earendil-works/pi-coding-agent";

import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import { ninsorAgentHome } from "../../../../platform/agent/node/host/core/hostPaths";
import { installModelConfig, migrateModelInputCapabilities, syncProviderRuntimeAuthAndEnv } from "../providers";
import { hydrateCachedServerCatalog, installServerCatalog, syncServerModelsCatalog } from "../providers/serverCatalog";

export async function bootstrapModelRuntime(
  state: AgentHostState,
): Promise<ModelRuntime> {
  installModelConfig({ state, ninsorAgentHome });
  await migrateModelInputCapabilities();
  const modelRuntime = await ModelRuntime.create({
    authPath: join(ninsorAgentHome(), "auth.json"),
    modelsPath: join(ninsorAgentHome(), "models.json"),
    refreshOnCreate: false,
  });
  state.modelRuntime = modelRuntime;
  state.providerRegistry.clear();

  await syncProviderRuntimeAuthAndEnv();

  installServerCatalog({ state, ninsorAgentHome });
  await hydrateCachedServerCatalog(modelRuntime);
  void syncServerModelsCatalog().catch((error) => {
    console.warn("[app] background server model catalog sync failed", error);
  });

  return modelRuntime;
}
