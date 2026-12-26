/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import {
  createPluginStateStore,
  type PluginStateStore,
  type PluginCommitMarker,
} from "@app/pluginHost";

import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import { ElectronHarnessPluginLoader } from "../plugins/profile/loader";
import { artifactPackageJsonByName } from "../plugins/profile/paths";
import { createProfileArtifactResolvers } from "../workspace/profileArtifactResolution";
import { resolveDeepSeekRuntimeModule } from "../../deepseek/deepseekRuntime";

export interface InitPluginLoaderDeps {
  state: AgentHostState;
  cwd: string;
   
  context: import("@app/cordis").Context;
  baseUrl: string;
   
  emitPluginEvent: (type: string, payload: unknown) => void;
   
  appCorePlugin: unknown;
   
  appCapabilityPluginIndex: ReadonlyMap<string, unknown>;
}

export async function initPluginLoader(deps: InitPluginLoaderDeps): Promise<{
  loader: ElectronHarnessPluginLoader;
  pluginState: PluginStateStore;
}> {
  const {
    state,
    cwd,
    context,
    baseUrl,
    emitPluginEvent,
    appCorePlugin,
    appCapabilityPluginIndex,
  } = deps;

  const loader = new ElectronHarnessPluginLoader({
    context,
    baseUrl,
    importer: async (specifier, requestBaseUrl): Promise<unknown> => {

      if (specifier === "app:core") return appCorePlugin;
      const capability = appCapabilityPluginIndex.get(specifier);
      if (capability) return capability;
      const runtimeAlias = resolveDeepSeekRuntimeModule(specifier);
      if (runtimeAlias !== undefined) return runtimeAlias;
      if (specifier.startsWith(".")) {
        return import(/* @vite-ignore */ new URL(specifier, requestBaseUrl ?? baseUrl).href);
      }
      if (state.profilePackageJson) {
        try {
          const resolved = createRequire(state.profilePackageJson).resolve(specifier);
          return import(/* @vite-ignore */ pathToFileURL(resolved).href);
        } catch {
          try {
            const packageJsonByName = await artifactPackageJsonByName(state.profilePackagePaths, state.cwd);
            const packageName = specifier
              .split("/")
              .slice(0, specifier.startsWith("@") ? 2 : 1)
              .join("/");
            const packageJson = packageJsonByName.get(packageName);
            if (packageJson) {
              const resolver = createProfileArtifactResolvers({
                packageJsonByName,
                profilePackageJson: state.profilePackageJson,
              });
              const resolved = await resolver.resolveModule(specifier, packageJson);
              return import(/* @vite-ignore */ pathToFileURL(resolved).href);
            }
          } catch {
             
          }
        }
      }
      try {
        return await import(/* @vite-ignore */ specifier);
      } catch (error) {

        if (specifier.startsWith("@deepseek-ai/")) {
          emitPluginEvent("plugin/failed", { id: specifier, name: specifier, error: String(error) });
          return { name: specifier, apply: () => () => undefined };
        }
        throw error;
      }
    },
    logger: (level, message) => {

      console[level](message);
      emitPluginEvent(`plugin/${level}`, { message });
    },
    onEvent: emitPluginEvent,
  });

  state.loader = loader;

  const pluginState = createPluginStateStore();
  state.pluginState = pluginState;
  try {
    const stored = await pluginState.read();
    state.ninsorAgentExtensionOverrides = stored?.ninsorAgentExtensions ?? {};
    state.pluginCommitGeneration = stored?.commit?.generation ?? 0;
    state.lastPluginCommitTransactionId = stored?.commit?.transactionId;
    state.lastPluginCommitMarker = (stored?.commit ?? undefined) as PluginCommitMarker | undefined;
  } catch (error) {
    console.warn("[app] failed to load Pi extension overrides", error);
  }

  void cwd;

  return { loader, pluginState };
}
