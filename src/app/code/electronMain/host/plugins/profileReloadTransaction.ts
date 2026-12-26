/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";
import { type NinsorAgentProfileSnapshot } from "./profile/snapshot";

export const RELOAD_DEBOUNCE_MS = 100;

export const RENDERER_RECEIPT_TIMEOUT_MS = 5000;

let state: AgentHostState | null = null;
let pluginLifecycleQueue: {
  enqueue: <T>(
    kind: string,
    target: string,
    operation: (transaction: any) => Promise<T>,
  ) => Promise<T>;
} | null = null;
let ninsorAgentRuntimeCoordinator: { reload: (reason: string) => Promise<void> } | null = null;
let emitPluginEvent: (type: string, payload: unknown) => void = () => undefined;

let captureNinsorProfileSnapshotImpl: () => NinsorAgentProfileSnapshot = () => {
  throw new Error("profile-reload-transaction: installProfileReloadTransaction() not called");
};
let restoreNinsorProfileSnapshotImpl: (snapshot: NinsorAgentProfileSnapshot) => void = () => undefined;
let captureReloadableContextServicesImpl: () => Map<string, unknown> = () => new Map();
let restoreCapturedContextServicesImpl: (captured: Map<string, unknown>) => void = () => undefined;
let captureDeepSeekCapabilityServicesImpl: () => Map<string, unknown> = () => new Map();
let restoreDeepSeekCapabilityServicesImpl: (
  captured?: Map<string, unknown>,
) => Promise<void> = async () => undefined;
let materializeAppProfileImpl: (options: any) => Promise<{
  profile: any;
  bundle: any;
}> = async () => {
  throw new Error("profile-reload-transaction: materializeAppProfileImpl not installed");
};
let runtimeProfileBundleImpl: (bundle: any) => Promise<any> = async () => null;
let createAppProfileImpl: () => any = () => ({ entries: [], patches: [] });
let composePluginPatchesImpl: (entries: readonly any[], patches: readonly any[][]) => any[] =
  () => [];
let syncDeepSeekCordisRuntimeImpl: (entries: readonly any[]) => Promise<void> = async () => undefined;
let deepSeekCoreRuntimeEntriesImpl: (patches: readonly any[]) => any[] = () => [];
let reconcileProfileArtifactsImpl: () => Promise<void> = async () => undefined;
let refreshHookConfigsImpl: () => Promise<void> = async () => undefined;
let reloadMcpImpl: () => Promise<void> = async () => undefined;
let reportNinsorExtensionErrorsImpl: () => void = () => undefined;
let readOverridePatchesImpl: () => Promise<readonly any[] | undefined> = async () => [];
let setProfileNinsorResourcePathsImpl: (paths: {
  extensions: string[];
  skills: string[];
  prompts: string[];
  themes: string[];
}) => void = () => undefined;
let startProfileWatchersImpl: () => Promise<void> = async () => undefined;
let configureNinsorExtensionsImpl: (specs: readonly any[]) => void = () => undefined;

export interface InstallProfileReloadTransactionDeps {
  state: AgentHostState;
  pluginLifecycleQueue: {
    enqueue: <T>(
      kind: string,
      target: string,
      operation: (transaction: any) => Promise<T>,
    ) => Promise<T>;
  };
  ninsorAgentRuntimeCoordinator: { reload: (reason: string) => Promise<void> };
  emitPluginEvent: (type: string, payload: unknown) => void;

  captureNinsorProfileSnapshot: () => NinsorAgentProfileSnapshot;
  restoreNinsorProfileSnapshot: (snapshot: NinsorAgentProfileSnapshot) => void;
  captureReloadableContextServices: () => Map<string, unknown>;
  restoreCapturedContextServices: (captured: Map<string, unknown>) => void;
  captureDeepSeekCapabilityServices: () => Map<string, unknown>;
  restoreDeepSeekCapabilityServices: (captured?: Map<string, unknown>) => Promise<void>;
  materializeAppProfile: (options: any) => Promise<{ profile: any; bundle: any }>;
  runtimeProfileBundle: (bundle: any) => Promise<any>;
  createAppProfile: () => any;
  composePluginPatches: (entries: readonly any[], patches: readonly any[][]) => any[];
  syncDeepSeekCordisRuntime: (entries: readonly any[]) => Promise<void>;
  deepSeekCoreRuntimeEntries: (patches: readonly any[]) => any[];
  reconcileProfileArtifacts: () => Promise<void>;
  refreshHookConfigs: () => Promise<void>;
  reloadMcp: () => Promise<void>;
  reportNinsorExtensionErrors: () => void;
  readOverridePatches: () => Promise<readonly any[] | undefined>;
  setProfileNinsorResourcePaths: (paths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  }) => void;
  startProfileWatchers: () => Promise<void>;
  configureNinsorExtensions: (specs: readonly any[]) => void;
}

export function installProfileReloadTransaction(
  deps: InstallProfileReloadTransactionDeps,
): void {
  if (deps.state) state = deps.state;
  if (deps.pluginLifecycleQueue) pluginLifecycleQueue = deps.pluginLifecycleQueue;
  if (deps.ninsorAgentRuntimeCoordinator) ninsorAgentRuntimeCoordinator = deps.ninsorAgentRuntimeCoordinator;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
  if (deps.captureNinsorProfileSnapshot) captureNinsorProfileSnapshotImpl = deps.captureNinsorProfileSnapshot;
  if (deps.restoreNinsorProfileSnapshot) restoreNinsorProfileSnapshotImpl = deps.restoreNinsorProfileSnapshot;
  if (deps.captureReloadableContextServices) captureReloadableContextServicesImpl = deps.captureReloadableContextServices;
  if (deps.restoreCapturedContextServices) restoreCapturedContextServicesImpl = deps.restoreCapturedContextServices;
  if (deps.captureDeepSeekCapabilityServices) captureDeepSeekCapabilityServicesImpl = deps.captureDeepSeekCapabilityServices;
  if (deps.restoreDeepSeekCapabilityServices) restoreDeepSeekCapabilityServicesImpl = deps.restoreDeepSeekCapabilityServices;
  if (deps.materializeAppProfile) materializeAppProfileImpl = deps.materializeAppProfile;
  if (deps.runtimeProfileBundle) runtimeProfileBundleImpl = deps.runtimeProfileBundle;
  if (deps.createAppProfile) createAppProfileImpl = deps.createAppProfile;
  if (deps.composePluginPatches) composePluginPatchesImpl = deps.composePluginPatches;
  if (deps.syncDeepSeekCordisRuntime) syncDeepSeekCordisRuntimeImpl = deps.syncDeepSeekCordisRuntime;
  if (deps.deepSeekCoreRuntimeEntries) deepSeekCoreRuntimeEntriesImpl = deps.deepSeekCoreRuntimeEntries;
  if (deps.reconcileProfileArtifacts) reconcileProfileArtifactsImpl = deps.reconcileProfileArtifacts;
  if (deps.refreshHookConfigs) refreshHookConfigsImpl = deps.refreshHookConfigs;
  if (deps.reloadMcp) reloadMcpImpl = deps.reloadMcp;
  if (deps.reportNinsorExtensionErrors) reportNinsorExtensionErrorsImpl = deps.reportNinsorExtensionErrors;
  if (deps.readOverridePatches) readOverridePatchesImpl = deps.readOverridePatches;
  if (deps.setProfileNinsorResourcePaths) setProfileNinsorResourcePathsImpl = deps.setProfileNinsorResourcePaths;
  if (deps.startProfileWatchers) startProfileWatchersImpl = deps.startProfileWatchers;
  if (deps.configureNinsorExtensions) configureNinsorExtensionsImpl = deps.configureNinsorExtensions;
}

export function __resetProfileReloadTransactionForTest(): void {
  state = null;
  pluginLifecycleQueue = null;
  ninsorAgentRuntimeCoordinator = null;
  emitPluginEvent = () => undefined;
}

export async function rollbackNinsorProfile(
  snapshot: NinsorAgentProfileSnapshot,
  capturedServices: Map<string, unknown> = new Map(),
  capturedCapabilities?: Map<string, unknown>,
): Promise<void> {
  if (!state) throw new Error("profile-reload-transaction: not installed");
  restoreNinsorProfileSnapshotImpl(snapshot);
  await startProfileWatchersImpl();
  if (snapshot.activePluginProfile) {
    await state.loader?.replaceProfile(snapshot.activePluginProfile);
  }
  const rollbackProfile = snapshot.activePluginProfile;
  await syncDeepSeekCordisRuntimeImpl(
    deepSeekCoreRuntimeEntriesImpl(
      composePluginPatchesImpl(
        rollbackProfile?.entries ?? [],
        rollbackProfile?.patches ?? [],
      ),
    ),
  );
  await reconcileProfileArtifactsImpl();
  await ninsorAgentRuntimeCoordinator!.reload("profile-rollback");
  await reloadMcpImpl();
  if (capturedCapabilities === undefined) {
    await restoreDeepSeekCapabilityServicesImpl();
  } else {
    await restoreDeepSeekCapabilityServicesImpl(capturedCapabilities);
  }
  restoreCapturedContextServicesImpl(capturedServices);
  reportNinsorExtensionErrorsImpl();
}

export function scheduleProfileReload(): void {
  if (!state) throw new Error("profile-reload-transaction: not installed");
  if (!pluginLifecycleQueue) throw new Error("profile-reload-transaction: queue not installed");
  if (!state.loader) return;
  if (state.profileReloadTimer) clearTimeout(state.profileReloadTimer);
  state.profileReloadTimer = setTimeout(() => {
    state!.profileReloadTimer = null;
    state!.profileReloadPromise = pluginLifecycleQueue!.enqueue(
      "profile-reload",
      "profile",
      async (transaction) => {
        const previous = captureNinsorProfileSnapshotImpl();
        const capturedServices = captureReloadableContextServicesImpl();
        const capturedCapabilities = captureDeepSeekCapabilityServicesImpl();
        try {
          const pluginTransactionId = typeof transaction.transactionId === "string" ? transaction.transactionId : undefined;
          const ninsorAgentGenerationBefore = state!.ninsorAgentGeneration;
          transaction.phase("prepare", "profile");
          const materialized = state!.profileOptions
            ? await materializeAppProfileImpl(state!.profileOptions)
            : null;
          const runtimeBundle = materialized
            ? await runtimeProfileBundleImpl(materialized.bundle)
            : null;

          if (materialized) {
            state!.profilePackageJson = materialized.profile.packageJson;
            state!.profilePackagePaths.splice(
              0,
              state!.profilePackagePaths.length,
              ...materialized.profile.packagePaths,
            );
          }
          if (materialized) {
            state!.profileNinsorExtensions = materialized.profile.ninsorAgentExtensions;
            state!.profileNinsorPackagePaths.splice(
              0,
              state!.profileNinsorPackagePaths.length,
              ...materialized.profile.ninsorAgentPackagePaths,
            );
            setProfileNinsorResourcePathsImpl(materialized.profile.ninsorAgentResourcePaths);
            configureNinsorExtensionsImpl(materialized.profile.ninsorAgentExtensions);
            await startProfileWatchersImpl();
          }

          const baseProfile = state!.baseProfile ?? createAppProfileImpl();
          const overrideLayers = await readOverridePatchesImpl();
          if (overrideLayers === undefined) {
            throw new Error("app-profile: override patch reload was rejected");
          }

          const nextEntries: any[] = [
            ...baseProfile.entries,
            ...(runtimeBundle?.entries ?? []),
          ];
          const nextPatches: any[][] = [
            ...(baseProfile.patches ?? []),
            ...(runtimeBundle?.patches ?? []),
            ...state!.storedLayers,
            ...overrideLayers,
          ];

          await state!.loader?.replaceProfile({
            entries: nextEntries,
            patches: nextPatches,
          });

          transaction.phase("cordis", "deepseek-cordis");
          await syncDeepSeekCordisRuntimeImpl(
            deepSeekCoreRuntimeEntriesImpl(
              composePluginPatchesImpl(nextEntries, nextPatches),
            ),
          );
          transaction.receipt("cordis", { profileEntries: nextEntries.length });

          state!.activePluginProfile = {
            entries: [...nextEntries],
            patches: [
              ...(baseProfile.patches ?? []),
              ...(runtimeBundle?.patches ?? []),
              ...state!.storedLayers,
              ...overrideLayers,
            ],
          };
          state!.profileBundle = runtimeBundle ?? null;

          transaction.phase("artifacts", "typert-remote");
          await reconcileProfileArtifactsImpl();
          transaction.receipt("artifacts", {
            remote: state!.profileRemoteContributions.size,
            typert: state!.profileTypertContributions.size,
          });
          await refreshHookConfigsImpl();

          if (state!.session && state!.ninsorAgentResourceLoader) {
            transaction.phase("pi", "pi-resource-loader");
            await ninsorAgentRuntimeCoordinator!.reload("profile-reload");
            transaction.receipt("pi", {
              generation: state!.ninsorAgentGeneration,
              previousGeneration: ninsorAgentGenerationBefore,
              ...(pluginTransactionId ? { transactionId: pluginTransactionId } : {}),
              extensions: state!.ninsorAgentExtensionStatuses.filter(
                (entry) => entry.state === "loaded",
              ).length,
            });
            transaction.phase("mcp", "mcp");
            await reloadMcpImpl();
            transaction.receipt("mcp");
            await restoreDeepSeekCapabilityServicesImpl(capturedCapabilities);
            restoreCapturedContextServicesImpl(capturedServices);
            reportNinsorExtensionErrorsImpl();
          }

          transaction.phase("renderer", "renderer-module-graph");
          transaction.receipt("rollback-previous", {
            ninsorAgentEntries: previous.ninsorAgentExtensionStatuses.length,
            capturedServices: capturedServices.size,
          });
          await transaction.awaitSurfaceReceipt(
            "renderer",
            RENDERER_RECEIPT_TIMEOUT_MS,
          );

          emitPluginEvent("profile/reloaded", {
            name: materialized?.profile.name ?? "desktop",
            ninsorAgentExtensions:
              materialized?.profile.ninsorAgentExtensions.map(
                (extension: any) => extension.id,
              ) ?? [],
          });
        } catch (error) {
          try {
            transaction.phase("rollback", "profile");
            await rollbackNinsorProfile(previous, capturedServices, capturedCapabilities);
            emitPluginEvent("profile/reload-failed", {
              error: String(error),
              rolledBack: true,
            });
          } catch (rollbackError) {
            emitPluginEvent("profile/reload-failed", {
              error: String(error),
              rolledBack: false,
              rollbackError: String(rollbackError),
            });
            throw error;
          }
          throw markPluginTransactionRolledBack(error);
        }
      },
    );

    void state!.profileReloadPromise.catch(() => undefined);
  }, RELOAD_DEBOUNCE_MS);
}

import { markPluginTransactionRolledBack } from "./pluginLifecycle";
