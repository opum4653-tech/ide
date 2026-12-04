/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "../mainAgent/core/stateShape";
import { type PiProfileSnapshot } from "./profile/snapshot";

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
let piRuntimeCoordinator: { reload: (reason: string) => Promise<void> } | null = null;
let emitPluginEvent: (type: string, payload: unknown) => void = () => undefined;

let capturePiProfileSnapshotImpl: () => PiProfileSnapshot = () => {
  throw new Error("profile-reload-transaction: installProfileReloadTransaction() not called");
};
let restorePiProfileSnapshotImpl: (snapshot: PiProfileSnapshot) => void = () => undefined;
let captureReloadableContextServicesImpl: () => Map<string, unknown> = () => new Map();
let restoreCapturedContextServicesImpl: (captured: Map<string, unknown>) => void = () => undefined;
let captureDeepSeekCapabilityServicesImpl: () => Map<string, unknown> = () => new Map();
let restoreDeepSeekCapabilityServicesImpl: (
  captured?: Map<string, unknown>,
) => Promise<void> = async () => undefined;
let materializeNinIDEProfileImpl: (options: any) => Promise<{
  profile: any;
  bundle: any;
}> = async () => {
  throw new Error("profile-reload-transaction: materializeNinIDEProfileImpl not installed");
};
let runtimeProfileBundleImpl: (bundle: any) => Promise<any> = async () => null;
let createNinIDEProfileImpl: () => any = () => ({ entries: [], patches: [] });
let composePluginPatchesImpl: (entries: readonly any[], patches: readonly any[][]) => any[] =
  () => [];
let syncDeepSeekCordisRuntimeImpl: (entries: readonly any[]) => Promise<void> = async () => undefined;
let deepSeekCoreRuntimeEntriesImpl: (patches: readonly any[]) => any[] = () => [];
let reconcileProfileArtifactsImpl: () => Promise<void> = async () => undefined;
let refreshHookConfigsImpl: () => Promise<void> = async () => undefined;
let reloadMcpImpl: () => Promise<void> = async () => undefined;
let reportPiExtensionErrorsImpl: () => void = () => undefined;
let readOverridePatchesImpl: () => Promise<readonly any[] | undefined> = async () => [];
let setProfilePiResourcePathsImpl: (paths: {
  extensions: string[];
  skills: string[];
  prompts: string[];
  themes: string[];
}) => void = () => undefined;
let startProfileWatchersImpl: () => Promise<void> = async () => undefined;
let configurePiExtensionsImpl: (specs: readonly any[]) => void = () => undefined;

export interface InstallProfileReloadTransactionDeps {
  state: AgentHostState;
  pluginLifecycleQueue: {
    enqueue: <T>(
      kind: string,
      target: string,
      operation: (transaction: any) => Promise<T>,
    ) => Promise<T>;
  };
  piRuntimeCoordinator: { reload: (reason: string) => Promise<void> };
  emitPluginEvent: (type: string, payload: unknown) => void;

  capturePiProfileSnapshot: () => PiProfileSnapshot;
  restorePiProfileSnapshot: (snapshot: PiProfileSnapshot) => void;
  captureReloadableContextServices: () => Map<string, unknown>;
  restoreCapturedContextServices: (captured: Map<string, unknown>) => void;
  captureDeepSeekCapabilityServices: () => Map<string, unknown>;
  restoreDeepSeekCapabilityServices: (captured?: Map<string, unknown>) => Promise<void>;
  materializeNinIDEProfile: (options: any) => Promise<{ profile: any; bundle: any }>;
  runtimeProfileBundle: (bundle: any) => Promise<any>;
  createNinIDEProfile: () => any;
  composePluginPatches: (entries: readonly any[], patches: readonly any[][]) => any[];
  syncDeepSeekCordisRuntime: (entries: readonly any[]) => Promise<void>;
  deepSeekCoreRuntimeEntries: (patches: readonly any[]) => any[];
  reconcileProfileArtifacts: () => Promise<void>;
  refreshHookConfigs: () => Promise<void>;
  reloadMcp: () => Promise<void>;
  reportPiExtensionErrors: () => void;
  readOverridePatches: () => Promise<readonly any[] | undefined>;
  setProfilePiResourcePaths: (paths: {
    extensions: string[];
    skills: string[];
    prompts: string[];
    themes: string[];
  }) => void;
  startProfileWatchers: () => Promise<void>;
  configurePiExtensions: (specs: readonly any[]) => void;
}

export function installProfileReloadTransaction(
  deps: InstallProfileReloadTransactionDeps,
): void {
  if (deps.state) state = deps.state;
  if (deps.pluginLifecycleQueue) pluginLifecycleQueue = deps.pluginLifecycleQueue;
  if (deps.piRuntimeCoordinator) piRuntimeCoordinator = deps.piRuntimeCoordinator;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
  if (deps.capturePiProfileSnapshot) capturePiProfileSnapshotImpl = deps.capturePiProfileSnapshot;
  if (deps.restorePiProfileSnapshot) restorePiProfileSnapshotImpl = deps.restorePiProfileSnapshot;
  if (deps.captureReloadableContextServices) captureReloadableContextServicesImpl = deps.captureReloadableContextServices;
  if (deps.restoreCapturedContextServices) restoreCapturedContextServicesImpl = deps.restoreCapturedContextServices;
  if (deps.captureDeepSeekCapabilityServices) captureDeepSeekCapabilityServicesImpl = deps.captureDeepSeekCapabilityServices;
  if (deps.restoreDeepSeekCapabilityServices) restoreDeepSeekCapabilityServicesImpl = deps.restoreDeepSeekCapabilityServices;
  if (deps.materializeNinIDEProfile) materializeNinIDEProfileImpl = deps.materializeNinIDEProfile;
  if (deps.runtimeProfileBundle) runtimeProfileBundleImpl = deps.runtimeProfileBundle;
  if (deps.createNinIDEProfile) createNinIDEProfileImpl = deps.createNinIDEProfile;
  if (deps.composePluginPatches) composePluginPatchesImpl = deps.composePluginPatches;
  if (deps.syncDeepSeekCordisRuntime) syncDeepSeekCordisRuntimeImpl = deps.syncDeepSeekCordisRuntime;
  if (deps.deepSeekCoreRuntimeEntries) deepSeekCoreRuntimeEntriesImpl = deps.deepSeekCoreRuntimeEntries;
  if (deps.reconcileProfileArtifacts) reconcileProfileArtifactsImpl = deps.reconcileProfileArtifacts;
  if (deps.refreshHookConfigs) refreshHookConfigsImpl = deps.refreshHookConfigs;
  if (deps.reloadMcp) reloadMcpImpl = deps.reloadMcp;
  if (deps.reportPiExtensionErrors) reportPiExtensionErrorsImpl = deps.reportPiExtensionErrors;
  if (deps.readOverridePatches) readOverridePatchesImpl = deps.readOverridePatches;
  if (deps.setProfilePiResourcePaths) setProfilePiResourcePathsImpl = deps.setProfilePiResourcePaths;
  if (deps.startProfileWatchers) startProfileWatchersImpl = deps.startProfileWatchers;
  if (deps.configurePiExtensions) configurePiExtensionsImpl = deps.configurePiExtensions;
}

export function __resetProfileReloadTransactionForTest(): void {
  state = null;
  pluginLifecycleQueue = null;
  piRuntimeCoordinator = null;
  emitPluginEvent = () => undefined;
}

export async function rollbackPiProfile(
  snapshot: PiProfileSnapshot,
  capturedServices: Map<string, unknown> = new Map(),
  capturedCapabilities?: Map<string, unknown>,
): Promise<void> {
  if (!state) throw new Error("profile-reload-transaction: not installed");
  restorePiProfileSnapshotImpl(snapshot);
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
  await piRuntimeCoordinator!.reload("profile-rollback");
  await reloadMcpImpl();
  if (capturedCapabilities === undefined) {
    await restoreDeepSeekCapabilityServicesImpl();
  } else {
    await restoreDeepSeekCapabilityServicesImpl(capturedCapabilities);
  }
  restoreCapturedContextServicesImpl(capturedServices);
  reportPiExtensionErrorsImpl();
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
        const previous = capturePiProfileSnapshotImpl();
        const capturedServices = captureReloadableContextServicesImpl();
        const capturedCapabilities = captureDeepSeekCapabilityServicesImpl();
        try {
          const pluginTransactionId = typeof transaction.transactionId === "string" ? transaction.transactionId : undefined;
          const piGenerationBefore = state!.piGeneration;
          transaction.phase("prepare", "profile");
          const materialized = state!.profileOptions
            ? await materializeNinIDEProfileImpl(state!.profileOptions)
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
            state!.profilePiExtensions = materialized.profile.piExtensions;
            state!.profilePiPackagePaths.splice(
              0,
              state!.profilePiPackagePaths.length,
              ...materialized.profile.piPackagePaths,
            );
            setProfilePiResourcePathsImpl(materialized.profile.piResourcePaths);
            configurePiExtensionsImpl(materialized.profile.piExtensions);
            await startProfileWatchersImpl();
          }

          const baseProfile = state!.baseProfile ?? createNinIDEProfileImpl();
          const overrideLayers = await readOverridePatchesImpl();
          if (overrideLayers === undefined) {
            throw new Error("ninide-profile: override patch reload was rejected");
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

          if (state!.session && state!.piResourceLoader) {
            transaction.phase("pi", "pi-resource-loader");
            await piRuntimeCoordinator!.reload("profile-reload");
            transaction.receipt("pi", {
              generation: state!.piGeneration,
              previousGeneration: piGenerationBefore,
              ...(pluginTransactionId ? { transactionId: pluginTransactionId } : {}),
              extensions: state!.piExtensionStatuses.filter(
                (entry) => entry.state === "loaded",
              ).length,
            });
            transaction.phase("mcp", "mcp");
            await reloadMcpImpl();
            transaction.receipt("mcp");
            await restoreDeepSeekCapabilityServicesImpl(capturedCapabilities);
            restoreCapturedContextServicesImpl(capturedServices);
            reportPiExtensionErrorsImpl();
          }

          transaction.phase("renderer", "renderer-module-graph");
          transaction.receipt("rollback-previous", {
            piEntries: previous.piExtensionStatuses.length,
            capturedServices: capturedServices.size,
          });
          await transaction.awaitSurfaceReceipt(
            "renderer",
            RENDERER_RECEIPT_TIMEOUT_MS,
          );

          emitPluginEvent("profile/reloaded", {
            name: materialized?.profile.name ?? "desktop",
            piExtensions:
              materialized?.profile.piExtensions.map(
                (extension: any) => extension.id,
              ) ?? [],
          });
        } catch (error) {
          try {
            transaction.phase("rollback", "profile");
            await rollbackPiProfile(previous, capturedServices, capturedCapabilities);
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

import { markPluginTransactionRolledBack } from "../../plugins/pluginLifecycle";
