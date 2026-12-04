/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ModelRuntime } from "@earendil-works/pi-coding-agent";

import { type AgentHostState } from "../mainAgent/core/stateShape";
import { piHome } from "../mainAgent/core/hostPaths";
import { hydrateCachedServerCatalog, installServerCatalog, syncServerModelsCatalog } from "../providers/serverCatalog";

/**
 * Create ModelRuntime, hydrate BYOK credentials, and clear the provider
 * registry so the tracker can re-populate it on next registration.
 *
 * Side effects on `state`:
 *   - state.modelRuntime               — fresh ModelRuntime backed by piHome
 *   - state.providerRegistry           — cleared; tracker (installed by caller)
 *                                        will re-populate as extensions fire
 *
 * NOTE: The provider-registry tracker is NOT installed here. The caller
 * (agent-host.ts:initialize) installs it after this returns because the
 * tracker needs `emitPluginEvent`, which is owned by agent-host.ts. This
 * keeps bootstrap/model-runtime.ts free of agent-host imports.
 *
 * @param state - the host state singleton (DI)
 * @returns the created ModelRuntime so callers can chain model-related work.
 */
export async function bootstrapModelRuntime(
  state: AgentHostState,
): Promise<ModelRuntime> {
  const modelRuntime = await ModelRuntime.create({
    authPath: join(piHome(), "auth.json"),
    modelsPath: join(piHome(), "models.json"),
    refreshOnCreate: false,
  });
  state.modelRuntime = modelRuntime;

  await syncAuthCredentials(modelRuntime);

  installServerCatalog({ state, piHome });
  await hydrateCachedServerCatalog(modelRuntime);
  void syncServerModelsCatalog().catch((error) => {
    console.warn("[ninide] background server model catalog sync failed", error);
  });

  state.providerRegistry.clear();

  return modelRuntime;
}

async function syncAuthCredentials(runtime: ModelRuntime): Promise<void> {
  const authPath = join(piHome(), "auth.json");
  let entries: Record<string, unknown> = {};
  try {
    entries = JSON.parse(await readFile(authPath, "utf8"));
  } catch {
     
  }
  for (const [providerId, credential] of Object.entries(entries)) {
    const value = credential as { type?: string; key?: string };
    if (value?.type === "api_key" && typeof value.key === "string" && value.key.length > 0) {
      try {
        await runtime.setRuntimeApiKey(providerId, value.key);
      } catch (error) {
        console.error(`[ninide] failed to sync credential for ${providerId}`, error);
      }
    }
  }
}
