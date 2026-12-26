/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../../../../../platform/agent/node/host/core/stateShape";
import {
  refreshStoredPluginLayers as refreshStoredPluginLayersImpl,
  listPluginInventory as listPluginInventoryImpl,
  setPluginEnabledInternal as setPluginEnabledInternalImpl,
  reloadPluginInternal as reloadPluginInternalImpl,
  reloadNinsorExtensionsInternal as reloadNinsorExtensionsInternalImpl,
  updatePluginConfigInternal as updatePluginConfigInternalImpl,
  resetPluginStateInternal as resetPluginStateInternalImpl,
  setPluginEnabled as setPluginEnabledImpl,
  reloadPlugin as reloadPluginImpl,
  reloadNinsorExtensions as reloadNinsorExtensionsImpl,
  reloadNinsorRuntime as reloadNinsorRuntimeImpl,
  updatePluginConfig as updatePluginConfigImpl,
  resetPluginState as resetPluginStateImpl,
  enqueuePluginStateTransaction as enqueuePluginStateTransactionImpl,
  installProfileBundle as installProfileBundleImpl,
  removeProfileBundle as removeProfileBundleImpl,
} from "../../plugins/pluginMutations";

export function buildPluginLifecycleFacade(_state: AgentHostState) {
  return {
    refreshStoredPluginLayers: (updateActiveProfile = false) =>
      refreshStoredPluginLayersImpl(updateActiveProfile),
    listPluginInventory: () => listPluginInventoryImpl(),
    setPluginEnabledInternal: (id: string, enabled: boolean, transaction?: any) =>
      setPluginEnabledInternalImpl(id, enabled, transaction),
    reloadPluginInternal: (id: string, transaction?: any) =>
      reloadPluginInternalImpl(id, transaction),
    reloadNinsorExtensionsInternal: (transaction?: any) => reloadNinsorExtensionsInternalImpl(transaction),
    updatePluginConfigInternal: (id: string, config: unknown, transaction?: any) =>
      updatePluginConfigInternalImpl(id, config, transaction),
    resetPluginStateInternal: (id: string, transaction?: any) =>
      resetPluginStateInternalImpl(id, transaction),
    setPluginEnabled: (id: string, enabled: boolean) => setPluginEnabledImpl(id, enabled),
    reloadPlugin: (id: string) => reloadPluginImpl(id),
    reloadNinsorExtensions: () => reloadNinsorExtensionsImpl(),
    reloadNinsorRuntime: (reason = "internal-reload") => reloadNinsorRuntimeImpl(reason),
    updatePluginConfig: (id: string, config: unknown) => updatePluginConfigImpl(id, config),
    resetPluginState: (id: string) => resetPluginStateImpl(id),
    enqueuePluginStateTransaction: <T>(
      kind: "plugin-enable" | "plugin-config" | "plugin-reset",
      target: string,
      operation: (transaction: any) => Promise<T>,
    ) => enqueuePluginStateTransactionImpl(kind, target, operation),
    installProfileBundle: (sourcePath: string) => installProfileBundleImpl(sourcePath),
    removeProfileBundle: (name: string) => removeProfileBundleImpl(name),
  };
}
