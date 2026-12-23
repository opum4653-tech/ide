/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState, } from "../../../../../../packages/agents/main/src/core/stateShape";
import { createDefaultAgentHostState } from "../../../../../../packages/agents/main/src/core/defaultState";

let state: AgentHostState = createDefaultAgentHostState();
let emitPluginEvent: (type: string, payload: unknown) => void = () => undefined;
let isPathWithin: (parent: string, child: string) => boolean = () => false;
let profileArtifactModuleUrl: (id: string) => string = (id) => id;
let profilePackages: () => any = async () => [];
let pluginLifecycleQueue: { enqueue: (...args: any[]) => any } = { enqueue: () => undefined };
let piRuntimeCoordinator: { reload: (reason: string) => Promise<void> } = { reload: async () => undefined };
let setProfilePiResourcePaths: (...args: unknown[]) => unknown = () => undefined;
let refreshMarketplacePiResourcePaths: (...args: unknown[]) => unknown = () => undefined;
let refreshHookConfigs: (...args: unknown[]) => unknown = () => undefined;
let syncMarketplacePiExtensionStatuses: (...args: unknown[]) => unknown = () => undefined;
let startProfileWatchers: (...args: unknown[]) => unknown = () => undefined;
let readOverridePatches: (...args: any[]) => any = async () => [];
let runtimeProfileBundle: (...args: any[]) => any = () => undefined;
let reconcileProfileArtifacts: (...args: any[]) => any = async () => undefined;
let configurePiExtensions: (...args: unknown[]) => unknown = () => undefined;
let reportPiExtensionErrors: (...args: unknown[]) => unknown = () => undefined;
let captureReloadableContextServices: (...args: unknown[]) => unknown = () => undefined;
let restoreCapturedContextServices: (...args: unknown[]) => unknown = () => undefined;
let rollbackPiProfile: (...args: unknown[]) => unknown = async () => undefined;
let scheduleProfileReload: () => void = () => undefined;
let artifactPackageJsonByName: (...args: unknown[]) => unknown = () => undefined;
let discoverRendererPluginManifest: (...args: any[]) => any = async () => [];

export function installPluginMutations(deps: {
	state: AgentHostState;
	emitPluginEvent: (type: string, payload: unknown) => void;
	isPathWithin: (parent: string, child: string) => boolean;
	profileArtifactModuleUrl: (id: string) => string;
	profilePackages: () => any;
	pluginLifecycleQueue: { enqueue: (...args: any[]) => any };
	piRuntimeCoordinator: { reload: (reason: string) => Promise<void> };
	setProfilePiResourcePaths: (...args: unknown[]) => unknown;
	refreshMarketplacePiResourcePaths: (...args: unknown[]) => unknown;
	refreshHookConfigs: (...args: unknown[]) => unknown;
	syncMarketplacePiExtensionStatuses: (...args: unknown[]) => unknown;
	startProfileWatchers: (...args: unknown[]) => unknown;
	readOverridePatches: (...args: any[]) => any;
	runtimeProfileBundle: (...args: any[]) => any;
	reconcileProfileArtifacts: (...args: any[]) => any;
	configurePiExtensions: (...args: unknown[]) => unknown;
	reportPiExtensionErrors: (...args: unknown[]) => unknown;
	captureReloadableContextServices: (...args: unknown[]) => unknown;
	restoreCapturedContextServices: (...args: unknown[]) => unknown;
	rollbackPiProfile: (...args: unknown[]) => unknown;
	scheduleProfileReload: () => void;
	artifactPackageJsonByName: (...args: unknown[]) => unknown;
	discoverRendererPluginManifest: (...args: any[]) => any;
}): void {
	if (deps.state) state = deps.state;
	if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
	if (deps.isPathWithin) isPathWithin = deps.isPathWithin;
	if (deps.profileArtifactModuleUrl) profileArtifactModuleUrl = deps.profileArtifactModuleUrl;
	if (deps.profilePackages) profilePackages = deps.profilePackages;
	if (deps.pluginLifecycleQueue) pluginLifecycleQueue = deps.pluginLifecycleQueue;
	if (deps.piRuntimeCoordinator) piRuntimeCoordinator = deps.piRuntimeCoordinator;
	if (deps.setProfilePiResourcePaths) setProfilePiResourcePaths = deps.setProfilePiResourcePaths;
	if (deps.refreshMarketplacePiResourcePaths) refreshMarketplacePiResourcePaths = deps.refreshMarketplacePiResourcePaths;
	if (deps.refreshHookConfigs) refreshHookConfigs = deps.refreshHookConfigs;
	if (deps.syncMarketplacePiExtensionStatuses) syncMarketplacePiExtensionStatuses = deps.syncMarketplacePiExtensionStatuses;
	if (deps.startProfileWatchers) startProfileWatchers = deps.startProfileWatchers;
	if (deps.readOverridePatches) readOverridePatches = deps.readOverridePatches;
	if (deps.runtimeProfileBundle) runtimeProfileBundle = deps.runtimeProfileBundle;
	if (deps.reconcileProfileArtifacts) reconcileProfileArtifacts = deps.reconcileProfileArtifacts;
	if (deps.configurePiExtensions) configurePiExtensions = deps.configurePiExtensions;
	if (deps.reportPiExtensionErrors) reportPiExtensionErrors = deps.reportPiExtensionErrors;
	if (deps.captureReloadableContextServices) captureReloadableContextServices = deps.captureReloadableContextServices;
	if (deps.restoreCapturedContextServices) restoreCapturedContextServices = deps.restoreCapturedContextServices;
	if (deps.rollbackPiProfile) rollbackPiProfile = deps.rollbackPiProfile;
	if (deps.scheduleProfileReload) scheduleProfileReload = deps.scheduleProfileReload;
	if (deps.artifactPackageJsonByName) artifactPackageJsonByName = deps.artifactPackageJsonByName;
	if (deps.discoverRendererPluginManifest) discoverRendererPluginManifest = deps.discoverRendererPluginManifest;
}
import * as piResources from "../pi/piResources";
import { providerCatalog } from "../../../../../../packages/agents/main/src/agentModel";
import {
  composePluginPatches,
  installProfilePackage,
  materializeAppProfile,
  removeProfilePackage,
  discoverRendererPluginEntries,
  type PluginProfile,
  type PluginStatus,
  type ProfilePackageInfo,
  type RendererPluginManifestEntry,
} from "@app/plugin-host";
import { createAppProfile } from "@app/bundle-base";
import { createProfileArtifactResolvers } from "../workspace/profileArtifactResolution";
import { appDeepSeekRendererEntries } from "@app/bundle-base";
import { capturePiProfileSnapshot } from "./profile/snapshot";
import {
  markPluginTransactionRolledBack,
  type PluginTransactionContext,
} from "./pluginLifecycle";
import type { PiExtensionStatus } from "../pi/piExtensions";
import { captureDeepSeekCapabilityServices, restoreDeepSeekCapabilityServices } from "../permissions/workbenchScope";
import { syncDeepSeekCordisRuntime, deepSeekCoreRuntimeEntries } from "../providers/deepseek/cordisRuntime";
import { reloadMcp } from "./mcpRuntime";
import { drainActiveHookProcesses } from "../core/agentHooks";
type ProviderInventoryEntry = any;
import type { ProviderRegistrySource } from "../../../../../../packages/agents/main/src/agentHostProviderRegistry";

import { reloadProfile } from "./surface/reloadProfile";
export { reloadProfile };

export async function installProfileBundle(sourcePath: string): Promise<ProfilePackageInfo> {
  if (!state.profileOptions) throw new Error("app-profile: profile is not initialized");
  const result = await installProfilePackage(state.profileOptions, sourcePath);
  await reloadProfile(state, scheduleProfileReload);
  return result;
}

export async function removeProfileBundle(name: string): Promise<void> {
  if (!state.profileOptions) throw new Error("app-profile: profile is not initialized");
  await removeProfilePackage(state.profileOptions, name);
  await reloadProfile(state, scheduleProfileReload);
}

export async function refreshStoredPluginLayers(updateActiveProfile = false): Promise<void> {
  const nextLayers = state.pluginState ? await state.pluginState.composePatches() : [];
  state.storedLayers = nextLayers;
  if (!updateActiveProfile || !state.activePluginProfile) return;
  const overrideLayers = await readOverridePatches();
  if (overrideLayers === undefined) throw new Error("app-profile: override patch reload was rejected");
  const baseProfile = state.baseProfile;
  state.activePluginProfile = {
    entries: [...state.activePluginProfile.entries],
    patches: [
      ...(baseProfile?.patches ?? []),
      ...(state.profileBundle?.patches ?? []),
      ...nextLayers,
      ...overrideLayers,
    ],
  };
}

export async function listPluginInventory(): Promise<{
  entries: PluginStatus[];
  piExtensions: PiExtensionStatus[];
  renderers: RendererPluginManifestEntry[];
  packages: ProfilePackageInfo[];
  providers: ProviderInventoryEntry[];
  terminals: {
    backends: string[];
    sessionCount: number;
  };
}> {
  const catalog = await providerCatalog();
  const providers: ProviderInventoryEntry[] = catalog.providers.map((row) => ({
    id: row.id,
    source: (row as { source?: ProviderRegistrySource }).source ?? "builtin",
    ...((row as { extensionPath?: string }).extensionPath
      ? { extensionPath: (row as { extensionPath?: string }).extensionPath }
      : {}),
  }));
  return {
    entries: state.loader?.list() ?? [],
    piExtensions: state.piExtensionStatuses.map((status) => ({ ...status })),
    renderers: await discoverRendererPluginManifest(),
    packages: state.profileOptions ? await profilePackages() : [],
    providers,
    terminals: {
      backends: state.terminalRuntime?.listBackends() ?? [],
      sessionCount: state.terminalRuntime?.sessionCount ?? 0,
    },
  };
}

export async function setPluginEnabledInternal(id: string, enabled: boolean, transaction?: PluginTransactionContext): Promise<PluginStatus | null> {

  const { listPlugins, setPluginEnabled } = await import("../piResources/marketplace");
  const marketplacePlugins = await listPlugins(state.cwd);
  const marketplacePlugin = marketplacePlugins.find((plugin) => plugin.id === id || plugin.name === id || (
    state.piExtensionStatuses.find((entry) => entry.id === id)?.source !== undefined
    && isPathWithin(plugin.root, state.piExtensionStatuses.find((entry) => entry.id === id)!.source!)
  ));
  if (marketplacePlugin) {
    const previousEnabled = marketplacePlugin.enabled;
    await setPluginEnabled(marketplacePlugin.name, enabled);
    try {
      transaction?.phase("pi", "marketplace-plugin");
      await reloadPiExtensionsInternal(transaction);
    } catch (error) {
      try {
        await piResources.setPluginEnabled(marketplacePlugin.name, previousEnabled);
        transaction?.phase("rollback", "marketplace-plugin");
        await reloadPiExtensionsInternal(transaction);
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], `app-agent: marketplace plugin rollback failed for ${marketplacePlugin.name}`);
      }
      throw error;
    }
    return state.piExtensionStatuses.find((entry) => entry.source?.startsWith(marketplacePlugin.root) || entry.id === marketplacePlugin.name) ?? null;
  }
  const piExtension = state.piExtensionStatuses.find((entry) => entry.id === id);
  if (piExtension) {
    if (piExtension.managed === false) throw new Error(`app-agent: Pi extension ${id} is auto-discovered and cannot be overridden from the profile panel`);
    if (!state.pluginState) throw new Error("app-agent: plugin state store not initialized");
    const snapshot = await state.pluginState.patchPiExtension(id, { enabled });
    state.piExtensionOverrides = snapshot.piExtensions ?? {};
    configurePiExtensions(state.profilePiExtensions);
    if (state.session) {
      transaction?.phase("pi", "pi-resource-loader");
      await piRuntimeCoordinator.reload(`plugin-enable:${id}`);
      reportPiExtensionErrors();
    }
    return state.piExtensionStatuses.find((entry) => entry.id === id) ?? null;
  }
  if (!state.loader) throw new Error("app-agent: plugin host not initialized");
  const captured = captureDeepSeekCapabilityServices();
  if (state.pluginState) await state.pluginState.patch(id, { disabled: !enabled });
  await refreshStoredPluginLayers();
  transaction?.phase("cordis", "plugin-loader") as any;
  await state.loader.update(id, { disabled: !enabled });
  await restoreDeepSeekCapabilityServices(captured);
  await refreshStoredPluginLayers(true);
  return state.loader.list().find((entry) => entry.id === id) ?? null;
}

export async function reloadPluginInternal(id: string, transaction?: PluginTransactionContext): Promise<PluginStatus | null> {

  const { listPlugins } = await import("../piResources/marketplace");
  const marketplacePlugins = await listPlugins(state.cwd);
  const marketplacePlugin = marketplacePlugins.find((plugin) => plugin.id === id || plugin.name === id || (
    state.piExtensionStatuses.find((entry) => entry.id === id)?.source !== undefined
    && isPathWithin(plugin.root, state.piExtensionStatuses.find((entry) => entry.id === id)!.source!)
  ));
  if (marketplacePlugin) {
    transaction?.phase("pi", "marketplace-plugin");
    await reloadPiExtensionsInternal(transaction);
    return state.piExtensionStatuses.find((entry) => entry.source?.startsWith(marketplacePlugin.root) || entry.id === marketplacePlugin.name) ?? null;
  }
  if (state.piExtensionStatuses.some((entry) => entry.id === id)) {
    if (!state.session) throw new Error("app-agent: Pi session is not initialized");
    transaction?.phase("pi", "pi-resource-loader");
    await piRuntimeCoordinator.reload(`plugin-reload:${id}`);
    reportPiExtensionErrors();
    await syncMarketplacePiExtensionStatuses(state);
    return state.piExtensionStatuses.find((entry) => entry.id === id) ?? null;
  }
  if (!state.loader) throw new Error("app-agent: plugin host not initialized");
  const captured = captureDeepSeekCapabilityServices();
  transaction?.phase("cordis", "plugin-loader") as any;
  await state.loader.reload(id);
  await restoreDeepSeekCapabilityServices(captured);
  return state.loader.list().find((entry) => entry.id === id) ?? null;
}

export async function reloadPiExtensionsInternal(transaction?: PluginTransactionContext): Promise<PiExtensionStatus[]> {
  if (!state.piResourceLoader) throw new Error("app-agent: Pi resource loader is not initialized");
  const previous = capturePiProfileSnapshot();
  const capturedCapabilities = captureDeepSeekCapabilityServices();
  const capturedServices = captureReloadableContextServices();
  try {
    transaction?.phase("prepare", "pi-profile");
    await drainActiveHookProcesses();
    await refreshMarketplacePiResourcePaths();
    const materialized = state.profileOptions ? await materializeAppProfile(state.profileOptions) : null;
    if (materialized) {
      const runtimeBundle = await runtimeProfileBundle(materialized.bundle);
      state.profilePackageJson = materialized.profile.packageJson;
      state.profilePackagePaths.splice(0, state.profilePackagePaths.length, ...materialized.profile.packagePaths);
      state.profileBundle = runtimeBundle as any;
      state.profilePiExtensions = materialized.profile.piExtensions;
      state.profilePiPackagePaths.splice(0, state.profilePiPackagePaths.length, ...materialized.profile.piPackagePaths);
      setProfilePiResourcePaths(materialized.profile.piResourcePaths);
      configurePiExtensions(materialized.profile.piExtensions);
      await startProfileWatchers();
      const baseProfile = state.baseProfile ?? createAppProfile();
      const overrideLayers = await readOverridePatches();
      if (overrideLayers === undefined) throw new Error("app-profile: override patch reload was rejected");
      const activeProfile: PluginProfile = {
        entries: [...baseProfile.entries, ...runtimeBundle.entries],
        patches: [
          ...(baseProfile.patches ?? []),
          ...(runtimeBundle.patches ?? []),
          ...state.storedLayers,
          ...overrideLayers,
        ],
      };
      await state.loader?.replaceProfile(activeProfile);
      state.activePluginProfile = activeProfile;
      transaction?.phase("cordis", "deepseek-cordis");
      await syncDeepSeekCordisRuntime(deepSeekCoreRuntimeEntries(composePluginPatches(
        activeProfile.entries,
        activeProfile.patches ?? [],
      )));
      transaction?.receipt("cordis", { profileEntries: activeProfile.entries.length });
      transaction?.phase("artifacts", "typert-remote");
      await reconcileProfileArtifacts();
      transaction?.receipt("artifacts", {
        remote: state.profileRemoteContributions.size,
        typert: state.profileTypertContributions.size,
      });
      await refreshHookConfigs();
    } else {
      configurePiExtensions(state.profilePiExtensions);
      const activeProfile = state.activePluginProfile;
      if (activeProfile) {
        await syncDeepSeekCordisRuntime(deepSeekCoreRuntimeEntries(composePluginPatches(
          activeProfile.entries,
          activeProfile.patches ?? [],
        )));
      }
    }
    transaction?.phase("pi", "pi-resource-loader");
    await piRuntimeCoordinator.reload("pi-extensions");
    transaction?.phase("mcp", "mcp");
    await reloadMcp(state);
    transaction?.receipt("mcp");
    await restoreDeepSeekCapabilityServices(capturedCapabilities);
    restoreCapturedContextServices(capturedServices);
    reportPiExtensionErrors();
    transaction?.receipt("pi", { extensions: state.piExtensionStatuses.filter((entry) => entry.state === "loaded").length });
    await syncMarketplacePiExtensionStatuses(state);
    emitPluginEvent("pi/extensions-reloaded", {
      extensions: state.piExtensionStatuses.map((extension) => ({ ...extension })),
    });
    return state.piExtensionStatuses.map((extension) => ({ ...extension }));
  } catch (error) {
    try {
      transaction?.phase("rollback", "pi-profile");
      await rollbackPiProfile(previous, capturedServices, capturedCapabilities);
      emitPluginEvent("pi/extensions-reload-failed", { error: String(error), rolledBack: true });
    } catch (rollbackError) {
      emitPluginEvent("pi/extensions-reload-failed", { error: String(error), rolledBack: false, rollbackError: String(rollbackError) });
      throw error;
    }
    throw markPluginTransactionRolledBack(error);
  }
}

export async function updatePluginConfigInternal(id: string, config: unknown, transaction?: PluginTransactionContext): Promise<PluginStatus | null> {
  const piExtension = state.piExtensionStatuses.find((entry) => entry.id === id);
  if (piExtension) {
    if (piExtension.managed === false) throw new Error(`app-agent: Pi extension ${id} is auto-discovered and cannot be overridden from the profile panel`);
    if (!state.pluginState) throw new Error("app-agent: plugin state store not initialized");
    const snapshot = await state.pluginState.patchPiExtension(id, { config });
    state.piExtensionOverrides = snapshot.piExtensions ?? {};
    configurePiExtensions(state.profilePiExtensions);
    if (state.session) {
      transaction?.phase("pi", "pi-resource-loader");
      await piRuntimeCoordinator.reload(`plugin-config:${id}`);
    reportPiExtensionErrors();
    await syncMarketplacePiExtensionStatuses(state);
    }
    return state.piExtensionStatuses.find((entry) => entry.id === id) ?? null;
  }
  if (!state.loader) throw new Error("app-agent: plugin host not initialized");
  const captured = captureDeepSeekCapabilityServices();
  if (state.pluginState) await state.pluginState.patch(id, { config });
  await refreshStoredPluginLayers();
  transaction?.phase("cordis", "plugin-loader") as any;
  await state.loader.update(id, { config });
  await restoreDeepSeekCapabilityServices(captured);
  await refreshStoredPluginLayers(true);
  return state.loader.list().find((entry) => entry.id === id) ?? null;
}

export async function resetPluginStateInternal(id: string, transaction?: PluginTransactionContext) {
  if (!state.pluginState) throw new Error("app-agent: plugin state store not initialized");
  if (state.piExtensionStatuses.some((entry) => entry.id === id)) {
    if (state.piExtensionStatuses.find((entry) => entry.id === id)?.managed === false) return state.pluginState.read();
    const snapshot = await state.pluginState.resetPiExtension(id);
    state.piExtensionOverrides = snapshot.piExtensions ?? {};
    configurePiExtensions(state.profilePiExtensions);
    if (state.session) {
      transaction?.phase("pi", "pi-resource-loader");
      await piRuntimeCoordinator.reload(`plugin-reset:${id}`);
      reportPiExtensionErrors();
    }
    return snapshot;
  }
  const snapshot = await state.pluginState.reset(id);
  await refreshStoredPluginLayers();
  if (state.loader && state.activePluginProfile) {
    const nextProfile: PluginProfile = {
      entries: [...state.activePluginProfile.entries],
      patches: [
        ...(state.baseProfile?.patches ?? []),
        ...(state.profileBundle?.patches ?? []),
        ...state.storedLayers,
        ...(await readOverridePatches() ?? []),
      ],
    };
    const captured = captureDeepSeekCapabilityServices();
    transaction?.phase("cordis", "plugin-loader") as any;
    await state.loader.replaceProfile(nextProfile);
    state.activePluginProfile = nextProfile;
    await restoreDeepSeekCapabilityServices(captured);
  }
  return snapshot;
}

export function setPluginEnabled(id: string, enabled: boolean): Promise<PluginStatus | null> {
  return enqueuePluginStateTransaction("plugin-enable", id, (transaction) => setPluginEnabledInternal(id, enabled, transaction));
}

export function reloadPlugin(id: string): Promise<PluginStatus | null> {
  return pluginLifecycleQueue.enqueue("plugin-reload", id, async (transaction: any) => {
    transaction.phase("prepare", "plugin");
    return reloadPluginInternal(id, transaction);
  });
}

export async function updateExtensionPolicy(policy: { allowlistPackageNames?: readonly string[]; denylistPackageNames?: readonly string[] }): Promise<{ ok: true; policy: { allowlistPackageNames: string[]; denylistPackageNames: string[] } }> {
  if (!state) throw new Error("plugin-mutations: not installed");
  const normalize = (values: readonly string[] | undefined) => [...new Set((values ?? []).filter((value): value is string => typeof value === "string" && value.trim().length > 0).map((value) => value.trim()))];
  state.piExtensionPolicy = {
    allowlistPackageNames: normalize(policy.allowlistPackageNames),
    denylistPackageNames: normalize(policy.denylistPackageNames),
  };
  await reloadPiExtensionsInternal();
  emitPluginEvent("pi/extension-policy-reloaded", { policy: state.piExtensionPolicy, generatedAt: new Date().toISOString() });
  return { ok: true, policy: { ...state.piExtensionPolicy } };
}

export function reloadPiExtensions(): Promise<PiExtensionStatus[]> {
  return pluginLifecycleQueue.enqueue("pi-reload", "all", (transaction: any) => reloadPiExtensionsInternal(transaction));
}

export async function reloadPiRuntime(reason = "internal-reload"): Promise<void> {
  await piRuntimeCoordinator.reload(reason);
  reportPiExtensionErrors();
}

export function updatePluginConfig(id: string, config: unknown): Promise<PluginStatus | null> {
  return enqueuePluginStateTransaction("plugin-config", id, (transaction) => updatePluginConfigInternal(id, config, transaction));
}

export function resetPluginState(id: string) {
  return enqueuePluginStateTransaction("plugin-reset", id, (transaction) => resetPluginStateInternal(id, transaction));
}

export function enqueuePluginStateTransaction<T>(
  kind: "plugin-enable" | "plugin-config" | "plugin-reset",
  target: string,
  operation: (transaction: PluginTransactionContext) => Promise<T>,
): Promise<T> {
  return pluginLifecycleQueue.enqueue(kind, target, async (transaction: any) => {
    const before = await state.pluginState?.read() ?? {
      updatedAt: new Date(0).toISOString(),
      overrides: {},
      piExtensions: {},
    };
    const activeProfileBefore = state.activePluginProfile;
    try {
      transaction.phase("prepare", "plugin-state");
      return await operation(transaction);
    } catch (error) {
      if (!state.pluginState) throw error;
      try {
        await state.pluginState.write(before);
        state.piExtensionOverrides = before.piExtensions ?? {};
        await refreshStoredPluginLayers();
        if (state.loader && activeProfileBefore) {
          transaction.phase("rollback", "plugin-state");
          await state.loader.replaceProfile(activeProfileBefore);
          state.activePluginProfile = activeProfileBefore;
        }
        configurePiExtensions(state.profilePiExtensions);
        if (state.session) {
          await piRuntimeCoordinator.reload(`plugin-rollback:${operation.name || "state"}`);
          await restoreDeepSeekCapabilityServices();
          reportPiExtensionErrors();
        }
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], "app-agent: plugin state rollback failed");
      }
      throw markPluginTransactionRolledBack(error);
    }
  });
}

export { ensureDefaultPiPackages } from "@app/plugin-host";
