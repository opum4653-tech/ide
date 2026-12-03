/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, shell, BrowserWindow } from "electron";
import { readFile, writeFile, mkdir, rename, rm, unlink, readdir, stat, open } from "node:fs/promises";
import { homedir } from "node:os";
import { casdoorAuth } from "../casdoor/casdoorAuth";
import { randomUUID } from "node:crypto";
import { resolve, join, dirname, basename } from "node:path";

import { piHome, isPathWithin, piSessionDir } from "./hostModules/hostPaths";
export { piHome, isPathWithin, piSessionDir };

import { buildPluginLifecycleFacade } from "./hostModules/facade/pluginLifecycleFacade";
import { buildProfileFacade } from "./hostModules/facade/profileFacade";
import { buildSessionLifecycleFacade } from "./hostModules/facade/sessionLifecycleFacade";

import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  createAgentSession,
  DefaultResourceLoader,
  SessionManager,
  ModelRuntime,
  ModelRegistry,
  collectEntriesForBranchSummary,
  prepareBranchEntries,
  type AgentSession,
  type AgentSessionEvent,
  type ExtensionFactory,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";
import { createPiPlanModeExtension } from "./piPlanMode";
import { formatBranchSummaryText as formatBranchSummaryTextExport } from "./branchSummaryFormat";
import { Context } from "@ninide/cordis";
import { HarnessCursorStore, agentHome } from "@ninide/storage";
import {
  HarnessPluginLoader,
  composePluginPatches,
  manifestToBundle,
  parseCordisPatch,
  patchRowsToNinIDE,
  readBundleManifest,
  type PluginStatus,
  type PluginBundle,
  type PluginEntryOptions,
  createPluginStateStore,
  type PluginStateStore,
  type PluginCommitMarker,
  type PluginPatch,
  type PluginProfile,
  discoverRemoteManifestEntries,
  discoverTypertManifestEntries,
  validateTypertHostContribution,
  composeRendererPluginBootGraph,
  type RendererPluginBootGraph,
  type RendererPluginManifestEntry,
  defaultNinIDEProfileHome,
  ensureNinIDEProfile,
  readNinIDEProfile,
  materializeNinIDEProfile,
  listProfilePackages,
  installProfilePackage,
  ensureDefaultPiPackages,
  removeProfilePackage,
  type DefaultPiPackageResult,
  type ProfilePackageInfo,
  type NinIDEProfileOptions,
  type NinIDEPiExtensionSpec,
  type TypertHostContribution,
  type PluginReadinessPhase,
  type PluginReadinessSnapshot,
  createPluginReadinessSnapshot,
  createGenerationGate,
  createPluginSnapshot,
  type PluginSnapshot,
  updateUnifiedPluginManifest,
  type UnifiedPluginSurfaceKind,
} from "@ninide/plugin-host";
import {
  createNinIDEProfile,
  ninIDECapabilityPluginIndex,
} from "@ninide/bundle-base";
import * as ninIDECorePlugin from "./ninideCorePlugin";
import { getActiveHarnessServer } from "../harness/harnessServer";
import { writePromptHistory } from "./piResources";
import * as piResources from "./piResources";
import { discoveredPiPackagePaths } from "./piExtensionDiscovery";
import { createMainTelemetrySink, type NinIDETelemetrySink } from "./piTelemetryBridge";
import { createStdoutSpanExporter } from "./piTelemetrySpanTree";
import type { TeamMemberInput, TeamRunner } from "@ninide/team-team";
import { createTaskAwareTool, harnessToolErrorResult, harnessToolFailureResult, normalizeHarnessPostResult } from "../taskAwareTool";
import {
  type ProviderRegistryRecord,
  type ProviderRegistrySource,
} from "./agentHostProviderRegistry";
import type { ProviderInventoryEntry } from "./agentHostProviderRegistry";

import { createPiHooksExtension, DefaultHookShellRunner, discoverHookConfigs, disposeActiveHookProcesses, drainActiveHookProcesses, hookConfigDiagnostics, hookConfigSummary, runHookPoint, type HookRuntimeConfig, type HookShellRunner } from "./agentHooks";
import { authorizeMcpServer } from "../mcpAuthorization";
import { projectMcpCapabilityGovernance } from "../mcpCapabilityGovernance";
import { emitContextEvent, emitPiSessionEvent } from "./piEventBridge";
import { bindCapabilityEventBridge } from "../capabilityEventBridge";
import { DeepSeekTypertService, type DeepSeekPiAgentRuntime, type DeepSeekPiToolHooks, type DeepSeekToolDecision, type DeepSeekToolExecution } from "../deepseek/deepseekRuntime";
import { DeepSeekCordisRuntime, type DeepSeekCordisInvocation, type DeepSeekCordisPluginEntry, type DeepSeekCordisRuntimeSnapshot } from "@ninide/plugin-host";
import {
  ensureContinuableSubagent as ensureContinuableSubagentImpl,
  type ContinuableSubagentRecord,
} from "./hostModules/deepseek/agentRuntime";
import { SessionEventLog, type SessionEventRecord } from "../session/sessionEventLog";
import { RemoteDispatcher } from "../harness/remoteDispatch";
import { serializeRemoteContribution } from "@ninide/plugin-host";
import {
  normalizePublishedRemoteContribution as normalizePublishedRemoteContributionPure,
  disposeProfileTypertRegistrations,
  type ProfileTypertRegistration,
} from "./hostModules/profile/contributionsPure";
import {
  discoverRendererPluginManifest as discoverRendererPluginManifestImpl,
  discoverRendererPluginManifestUncached as discoverRendererPluginManifestUncachedImpl,
} from "./hostModules/profile/rendererManifest";
import {
  discoverProfileRemoteContributionsImpl,
} from "./hostModules/profile/remoteContributions";
import {
  startProfileWatchers as startProfileWatchersImpl,
  stopProfileWatchers as stopProfileWatchersImpl,
} from "./hostModules/profile/watchers";
import { syncMarketplacePiExtensionStatuses as syncMarketplacePiExtensionStatusesImpl } from "./hostModules/profile/marketplaceStatus";
import {
  applyPiExtensionOverrides,
  builtinPiExtensionFactories,
  describeCompatibilityAdapterCommandsMarkdown,
  mergePiExtensionStatuses,
  piExtensionsResolvedPayload,
  resolvePiExtensions,
  type PiExtensionResolutionOptions,
  type PiExtensionStatus,
} from "./piExtensions";
import { createProfileArtifactResolvers, discoverProfilePackageJsons, toModuleUrl } from "./profileArtifactResolution";
import { createNinIDERpcUiContext } from "./piRpcUiContext";
import { resolvePermissionAction, type PermissionRule } from "@ninide/auth-permission";
import { agentPermissionBridge } from "./agentPermissionBridge";
import type { HookPermissionDecision, HookPermissionRequest } from "./agentHooks";
import type { DeepSeekWorkspace, DeepSeekWorkspaceId } from "../deepseek/deepseekRuntime";
import { WorkspaceOrderInvalidError } from "../deepseek/deepseekRuntime";
import { markPluginTransactionRolledBack, PluginLifecycleQueue, type PluginTransactionContext } from "./pluginLifecycle";
import { PiRuntimeCoordinator } from "./piRuntimeCoordinator";
import { PiSessionRuntime } from "./piSessionRuntime";
import { SessionAttachmentStore, type StoredSessionAttachment } from "../session/sessionAttachments";

import { DEEPSEEK_PI_BRIDGE_PROTOCOL, DEEPSEEK_PI_CAPABILITIES } from "./hostModules/dshBridgeHelpers";
import { PresetSessionRuntime } from "./presetSessionRuntime";
import { resolveAgentPresetSelection, sessionHasConversation } from "./agentPresetSelection";
import { createTerminalService, type TerminalRuntime } from "../deepseek/terminalRuntime";
import { SandboxPolicyService, SandboxRuntime, SubprocessRuntime } from "../deepseek/subprocessRuntime";
import { lifecycleEntry, lifecycleEvent, lifecycleRevisionFromEntries, NINIDE_LIFECYCLE_CUSTOM_TYPE, type NinIDELifecycleEvent } from "@ninide/core-session/lifecycle";
import { generateTraceId } from "@ninide/logging-shared";
import { hostReceived as hostReceivedLog, hostDispatched as hostDispatchedLog, hostFailed as hostFailedLog } from "./agentHostLog";
import type { NinIDEThinkingLevel } from "../ipc/validation";
import type {
  AgentHostState,
  AgentHostPendingUiRequest as PendingUiRequest,
  AgentHostEventHandler as EventHandler,
  AgentHostPluginEventHandler as PluginEventHandler,
  AgentHostUiRequestValue as UiRequestValue,
  AgentHostQuestionResponse as QuestionResponse,
  HostJobRecord,
  PiToolRegistry,
} from "./hostModules/stateShape";

type PromptResult = { itemId?: string };

export interface WorkspaceProjection {
  workspaceId: string;
  cwd: string;
  path: string;
  title: string;
  sessionCount: number;
  sessionIds: string[];
  createdAt: string;
  updatedAt: string;
  lastTitle?: string;
  archivedSessionIds: string[];
}

interface PiSessionFacade {
  readonly sessionId: string | undefined;
  readonly model: Model<any> | undefined;
  readonly thinkingLevel: NinIDEThinkingLevel | undefined;
  getSession: (sessionId?: string) => AgentSession | null;
  subscribe: (handler: EventHandler) => () => void;
  prompt: (text: string) => Promise<void>;
  promptContent: (content: readonly PiPromptContentPart[], mode?: "queue" | "steer", options?: { sessionId?: string }) => Promise<{ itemId?: string }>;
  abort: () => Promise<void>;
  setModel: (modelId: string) => Promise<void>;
  setThinkingLevel: (level: NinIDEThinkingLevel) => Promise<NinIDEThinkingLevel>;
}

export type PiPromptContentPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: string; data: string; name?: string };

export interface PiAgentRuntime {
	readonly tools: PiToolRegistry;
	getSession(sessionId?: string): AgentSession | null;
	getModel(): Model<any> | undefined;
	prompt(text: string): Promise<void>;
	abort(): Promise<void>;
	setModel(modelId: string): Promise<void>;
	onEvent(handler: EventHandler): () => void;
}

export type { AgentHostState } from "./hostModules/stateShape";

import { buildSessionCapabilityWrappers } from "./hostModules/bootstrap/sessionCapabilityWrappers";
import { createDefaultAgentHostState } from "./hostModules/defaultState";

import { registerLifecycleDefaultState } from "./hostModules/bootstrap/lifecyclePublic";
import { installInitOrchestration } from "./hostModules/initOrchestration";

export const state: AgentHostState = {
  ...createDefaultAgentHostState(),

  extensionsBound: null,
  toolRegistry: createToolRegistryStub(),

  remoteDispatcher: new RemoteDispatcher(() => []),
  attachmentStore: new SessionAttachmentStore(join(agentHome(), "ninide-attachments")),
};

registerLifecycleDefaultState(state);

queueMicrotask(() => {
  installInitOrchestration({ initialize, enqueueLifecycle });
});

export const lifecycleAppendQueues = new Map<string, Promise<void>>();

const pluginLifecycleFacade = buildPluginLifecycleFacade(state);
const profileFacade = buildProfileFacade(state);
const sessionLifecycleFacade = buildSessionLifecycleFacade(state);
const { installProfileBundle, removeProfileBundle } = pluginLifecycleFacade;
const {
  profilePatchPaths,
  profileResourceWatchPaths,
  marketplaceArtifactPackagePaths,
  artifactPackagePaths,
  stopProfileWatchers,
  listProfileRemoteContributions,
} = profileFacade;

const piSessionRuntime = new PiSessionRuntime();
state.resolveSession = (sessionId?: string) => piSessionRuntime.getSession(sessionId);
state.setSessionBusy = (sessionId: string, busy: boolean) => piSessionRuntime.setBusy(sessionId, busy);
state.hasBusySession = () => piSessionRuntime.hasBusySession();

const piRuntimeCoordinator = new PiRuntimeCoordinator({
  getSession: () => piSessionRuntime.session,
  getResourceLoader: () => state.piResourceLoader,
  generationGate: createGenerationGate(),
  onReload: (generation, reason) => {
    const previousGeneration = state.piGeneration;
    state.piGeneration = generation;
    for (const [requestId, request] of state.pendingUiRequests) {
      if (request.generation !== undefined && request.generation !== generation) {
        state.pendingUiRequests.delete(requestId);
        request.resolve(undefined);

        emitRendererEvent("pi://request-resolved", {
          kind: request.kind,
          requestId,
          sessionId: request.sessionId,
          cancelled: true,
        });
        emitPluginEvent("pi/ui-request-cancelled", {
          requestId,
          sessionId: request.sessionId,
          previousGeneration,
          generation,
          reason: reason ?? "pi-reload",
          diagnostic: "stale-generation",
        });
      }
    }
  },
  onReloadError: (error, reason) => {
    emitPluginEvent("pi/reload-failed", {
      reason: reason ?? "pi-reload",
      error: String(error),
      generation: state.piGeneration,
      diagnostic: "reload-failed",
    });
  },
});

import { publicQueueItems as publicQueueItemsImpl } from "./hostModules/sessionQueueItems";
export function publicQueueItems(activeSession: AgentSession | null): readonly unknown[] {
  return publicQueueItemsImpl(activeSession);
}

import { paginateHistoryEntries as paginateHistoryEntriesImpl } from "./hostModules/pagination";
export const paginateHistoryEntries = paginateHistoryEntriesImpl;

import {
  enqueueLifecycle as enqueueLifecycleImpl,
  getInitialisationPromise,
  setInitialisationPromise,
} from "./hostModules/lifecycle";
const enqueueLifecycle = enqueueLifecycleImpl;
void getInitialisationPromise;
void setInitialisationPromise;

import {
  capturePiProfileSnapshot as capturePiProfileSnapshotImpl,
  restorePiProfileSnapshot as restorePiProfileSnapshotImpl,
  type PiProfileSnapshot,
} from "./hostModules/profile/snapshot";
const capturePiProfileSnapshot = capturePiProfileSnapshotImpl;
const restorePiProfileSnapshot = restorePiProfileSnapshotImpl;
export type { PiProfileSnapshot };

import {
  installModelConfig,
  readModelsConfig as readModelsConfigImpl,
  saveProvider as saveProviderImpl,
  saveModel as saveModelImpl,
  deleteModel as deleteModelImpl,
  deleteProvider as deleteProviderImpl,
} from "./hostModules/modelsConfig";

import {
  questionAnswer as questionAnswerImpl,
  deepSeekCordisSnapshot as deepSeekCordisSnapshotImplFn,
  deepSeekPiBridgeDescription as deepSeekPiBridgeDescriptionImplFn,
  invokeDeepSeekCordis as invokeDeepSeekCordisImplFn,
} from "./hostModules/dshBridgeHelpers";

function questionAnswer(value: UiRequestValue, questionKey?: string): string | undefined {
  return questionAnswerImpl(value, questionKey);
}

function deepSeekCordisSnapshot(): DeepSeekCordisRuntimeSnapshot | null {
  return deepSeekCordisSnapshotImplFn();
}

function deepSeekPiBridgeDescription(): {
  protocol: typeof DEEPSEEK_PI_BRIDGE_PROTOCOL;
  runtime: "pi";
  capabilities: typeof DEEPSEEK_PI_CAPABILITIES;
} {
  return deepSeekPiBridgeDescriptionImplFn();
}

async function invokeDeepSeekCordis(invocation: DeepSeekCordisInvocation): Promise<unknown> {
  return invokeDeepSeekCordisImplFn(invocation);
}

function invokeRemote(request: unknown): Promise<unknown> {
  return invokeRemoteImpl({
    context: state.context as { get?: (key: string) => unknown } | null,
    remoteDispatcher: state.remoteDispatcher as never,
    remoteServiceContext,
    request,
  });
}

import {
  invokeRemote as invokeRemoteImpl,
  deepSeekCordisSnapshot as deepSeekCordisSnapshotImpl,
  deepSeekPiBridgeDescription as deepSeekPiBridgeDescriptionImpl,
  invokeDeepSeekCordis as invokeDeepSeekCordisImpl,
} from "./hostModules/deepseek/bridge";

import {
  harnessCursorPath as harnessCursorPathImpl,
  getHarnessCursorStore as getHarnessCursorStoreImpl,
  harnessResumeTokenPath as harnessResumeTokenPathImpl,
  getHarnessResumeToken as getHarnessResumeTokenImpl,
  setHarnessResumeToken as setHarnessResumeTokenImpl,
  readHarnessSessionCursors as readHarnessSessionCursorsImpl,
  writeHarnessSessionCursors as writeHarnessSessionCursorsImpl,
  getHarnessSessionCursors as getHarnessSessionCursorsImpl,
  setHarnessSessionCursors as setHarnessSessionCursorsImpl,
  listCommands as listCommandsImpl,
  listSkills as listSkillsImpl,
  resourceInventory as resourceInventoryImpl,
} from "./hostModules/harnessCursors";

import {
  reloadMcp as reloadMcpImpl,
  runMcpAuthorization as runMcpAuthorizationImpl,
  authorizeMcp as authorizeMcpImpl,
  cancelMcpAuthorization as cancelMcpAuthorizationImpl,
  mcpStatus as mcpStatusImpl,
  mcpCapabilityGovernance as mcpCapabilityGovernanceImpl,
} from "./hostModules/mcpRuntime";

import {
  createDeepSeekPiToolPlugin,
  syncDeepSeekCordisRuntime,
  deepSeekCoreRuntimeEntries,
  filterPublishedCoreBundle,
  allowDeepSeekCordisInvocation,
  isDeepSeekCorePackage,
  currentSessionProjection,
} from "./hostModules/deepseek/cordisRuntime";

import { composeHostRunnerEntries } from "./hostModules/deepseek/hostRunnerEntries";

import {
  captureDeepSeekCapabilityServices,
  restoreDeepSeekCapabilityServices,
  remoteServiceContext,
  ensureTypertReady,
  restoreRemoteService,
  transitionDshGoal,
  listDshFileReferences,
  listPiWorkspaces,
  workspaceRegistry,
  listWorkspaces,
  createWorkspace,
  renameWorkspace,
  deleteWorkspace,
  insertWorkspaceBefore,
  insertWorkspaceSessionBefore,
  archiveWorkspaceSession,
  bindCurrentSessionToTenant,
} from "./hostModules/workbenchScope";

import {
  getSession as getSessionImpl,
  onEvent as onEventImpl,
  onPluginEvent as onPluginEventImpl,
  prompt as promptImpl,
  promptContent as promptContentImpl,
  updateSessionQueue as updateSessionQueueImpl,
  readSessionAttachment as readSessionAttachmentImpl,
  steer as steerImpl,
  followUp as followUpImpl,
  abort as abortImpl,
} from "./hostModules/agentPrompt";

import {
  setModel as setModelImpl,
  setThinkingLevel as setThinkingLevelImpl,
  getModel as getModelImpl,
  getModelRuntime as getModelRuntimeImpl,
  getCwd as getCwdImpl,
  authStatus as authStatusImpl,
  providerCatalog as providerCatalogImpl,
} from "./hostModules/agentModel";

import {
  loadSession as loadSessionImpl,
  sessionInfo as sessionInfoImpl,
  sessionUsage as sessionUsageImpl,
  sessionFile as sessionFileImpl,
  sessionFileResult as sessionFileResultImpl,
  rewindSession as rewindSessionImpl,
  formatBranchSummaryText as formatBranchSummaryTextImpl,
  renameSession as renameSessionImpl,
  deleteSession as deleteSessionImpl,
} from "./hostModules/sessionStore";

import {
  listSessions as listSessionsImpl,
  updateSessionMetadata as updateSessionMetadataImpl,
  clearSessionMetadata as clearSessionMetadataImpl,
  setSessionArchived as setSessionArchivedImpl,
  setAllArchived as setAllArchivedImpl,
  setSessionExpert as setSessionExpertImpl,
  setSessionPinned as setSessionPinnedImpl,
} from "./hostModules/sessionMetadata";

import {
  captureFileSnapshot as captureFileSnapshotImpl,
  restoreSingleFileSnapshot as restoreSingleFileSnapshotImpl,
  acceptFileSnapshots as acceptFileSnapshotsImpl,
  listFileDecisions as listFileDecisionsImpl,
} from "./hostModules/rewindSnapshot";
const captureFileSnapshot = captureFileSnapshotImpl;

import {
  listRunningTasks as listRunningTasksImpl,
  listSubagentChildren as listSubagentChildrenImpl,
  listSessionJobs as listSessionJobsImpl,
  subagentHistory as subagentHistoryImpl,
  promptSubagent as promptSubagentImpl,
  interruptSubagent as interruptSubagentImpl,
  killTask as killTaskImpl,
  inspirationGenerate as inspirationGenerateImpl,
} from "./hostModules/subagentRuntime";
export type { HarnessSubagentEntry, HarnessJobView } from "./hostModules/subagentRuntime";

import {
  pluginSnapshot as pluginSnapshotImpl,
  pluginEvents as pluginEventsImpl,
  pluginEventLogCursor as pluginEventLogCursorImpl,
  reportActivePluginTransaction as reportActivePluginTransactionImpl,
  listActivePluginTransactions as listActivePluginTransactionsImpl,
} from "./hostModules/pluginState";
const pluginSnapshot = () => pluginSnapshotImpl();
const pluginEvents = (query?: any) => pluginEventsImpl(query);
const pluginEventLogCursor = (query?: any) => pluginEventLogCursorImpl(query);

import {
  getStoredPluginState as getStoredPluginStateImpl,
  listRendererPluginEntries as listRendererPluginEntriesImpl,
  rendererPluginBootGraph as rendererPluginBootGraphImpl,
  resolveRendererPluginModule as resolveRendererPluginModuleImpl,
} from "./hostModules/pluginRuntime";
const getStoredPluginState = () => getStoredPluginStateImpl(state);

import {
  setPluginEnabledInternal as setPluginEnabledInternalImpl,
  reloadPluginInternal as reloadPluginInternalImpl,
  reloadPiExtensionsInternal as reloadPiExtensionsInternalImpl,
  updatePluginConfigInternal as updatePluginConfigInternalImpl,
  resetPluginStateInternal as resetPluginStateInternalImpl,
  setPluginEnabled as setPluginEnabledImpl,
  reloadPlugin as reloadPluginImpl,
  reloadPiExtensions as reloadPiExtensionsImpl,
  updateExtensionPolicy as updateExtensionPolicyImpl,
  reloadPiRuntime as reloadPiRuntimeImpl,
  updatePluginConfig as updatePluginConfigImpl,
  resetPluginState as resetPluginStateImpl,
  enqueuePluginStateTransaction as enqueuePluginStateTransactionImpl,
  refreshStoredPluginLayers as refreshStoredPluginLayersImpl,
  listPluginInventory as listPluginInventoryImpl,
  installProfileBundle as installProfileBundleImpl,
  ensureDefaultPiPackages as ensureDefaultPiPackagesImpl,
  removeProfileBundle as removeProfileBundleImpl,
  reloadProfile as reloadProfileImpl,
} from "./hostModules/pluginMutations";
import {
  reserveDeepSeekAgent as reserveDeepSeekAgentImpl,
  reserveDeepSeekPreparation as reserveDeepSeekPreparationImpl,
  createDeepSeekAgent as createDeepSeekAgentImpl,
  resumeDeepSeekAgent as resumeDeepSeekAgentImpl,
} from "./hostModules/deepseek/agentRuntime";

import {
  listPersistedSessionInfos as listPersistedSessionInfosImpl,
  listPersistedSessionHeaders as listPersistedSessionHeadersImpl,
  readPersistedSessionHeader as readPersistedSessionHeaderImpl,
  readPersistedSessionEntries as readPersistedSessionEntriesImpl,
  readPersistedSessionRaw as readPersistedSessionRawImpl,
  readPersistedSessionRevision as readPersistedSessionRevisionImpl,
  listPersistedSessionInfos as listPersistedSessionInfosBare,
  readPersistedSessionHeader as readPersistedSessionHeaderBare,
  appendPersistedSessionEntries as appendPersistedSessionEntriesImpl,
  appendPersistedSessionEntry as appendPersistedSessionEntryImpl,
  appendLifecycleSessionEntry as appendLifecycleSessionEntryImpl,
  createPersistedSession as createPersistedSessionImpl,
  persistPiSessionHeader as persistPiSessionHeaderImpl,
} from "./hostModules/sessionStore";

import {
  overridePatchPath as overridePatchPathImpl,
  readOverridePatches,
} from "./hostModules/profile/overridePatches";
import {
  marketplaceBundles as marketplaceBundlesImpl,
  runtimeProfileBundle,
  mergePluginBundles as mergePluginBundlesImpl,
} from "./hostModules/profile/bundles";

export async function invokeConnection(
	method: string,
	payload: unknown,
	request: import("../deepseek/deepseekRuntime").DeepSeekConnectionDispatchContext = { authority: "loopback" },
): Promise<{ handled: boolean; value?: unknown }> {
	const connection = state.context?.get("connection") as { dispatch?: (method: string, payload: unknown, signal: AbortSignal, request: import("../deepseek/deepseekRuntime").DeepSeekConnectionDispatchContext) => Promise<{ handled: boolean; value?: unknown }> } | undefined;
	if (!connection?.dispatch) return { handled: false };
	return connection.dispatch(method, payload, new AbortController().signal, request);
}

function isCurrentSessionPath(sessionPath: string | undefined, cwd: string | undefined): boolean {
  if (!sessionPath || !state.session || (cwd && cwd !== state.cwd)) return false;
  return state.session.sessionManager.getSessionFile() === sessionPath;
}

import {
  setProfilePiResourcePaths as setProfilePiResourcePathsImpl,
  refreshMarketplacePiResourcePaths as refreshMarketplacePiResourcePathsImpl,
  nativePiResourcePaths as nativePiResourcePathsImpl,
  profileArtifactModuleUrl as profileArtifactModuleUrlImpl,
} from "./hostModules/profile/resourcePaths";

export function setProfilePiResourcePaths(paths: {
  extensions: readonly string[];
  skills: readonly string[];
  prompts: readonly string[];
  themes: readonly string[];
}): void {
  return setProfilePiResourcePathsImpl(paths);
}

export async function refreshMarketplacePiResourcePaths(): Promise<void> {
  return refreshMarketplacePiResourcePathsImpl();
}

function nativePiResourcePaths(): {
  additionalSkillPaths: string[];
  additionalPromptTemplatePaths: string[];
  additionalThemePaths: string[];
} {
  return nativePiResourcePathsImpl();
}

export function profileArtifactModuleUrl(path: string): string {
  return profileArtifactModuleUrlImpl(path);
}

import { refreshPiExtensions as refreshPiExtensionsImpl } from "./hostModules/piRuntimeRefresh";
function refreshPiExtensions(): void {
  return refreshPiExtensionsImpl();
}

import {
  createToolRegistry as createToolRegistryImpl,
  createToolRegistryStub,
  createPiRuntime as createPiRuntimeImpl,
  createPiSessionFacade as createPiSessionFacadeImpl,
  listAllPiSessions as listAllPiSessionsImpl,
  persistedSessionPath as persistedSessionPathImpl,
} from "./hostModules/piRuntimeFactories";

function createToolRegistry(onChange?: () => void) {
  return createToolRegistryImpl(onChange);
}

function createPiRuntime() {
  return createPiRuntimeImpl();
}

function createPiSessionFacade() {
  return createPiSessionFacadeImpl();
}

export async function listAllPiSessions() {
  return listAllPiSessionsImpl();
}

export async function persistedSessionPath(sessionId: string | undefined) {
  return persistedSessionPathImpl(sessionId);
}

import {
  profilePatchPaths as profilePatchPathsImpl,
  profileResourceWatchPaths as profileResourceWatchPathsImpl,
  marketplaceArtifactPackagePaths as marketplaceArtifactPackagePathsImpl,
  artifactPackagePaths as artifactPackagePathsImpl,
  artifactPackageJsonByName,
  packageRootForLoaderSpecifier as packageRootForLoaderSpecifierImpl,
} from "./hostModules/profile/paths";

const sessionCapabilityWrappers = buildSessionCapabilityWrappers({ state, piSessionDir });
const {
  compact,
  setAutoCompaction,
  setAutoRetry,
  abortRetry: abortRetryFn,
  abortBash: abortBashFn,
  setSteeringMode: setSteeringModeFn,
  setFollowUpMode: setFollowUpModeFn,
  getSessionStats: getSessionStatsFn,
  getAvailableThinkingLevels: getAvailableThinkingLevelsFn,
  forkSession: forkSessionFn,
  getSessionTree: getSessionTreeFn,
  getCompactionSettings: getCompactionSettingsFn,
} = sessionCapabilityWrappers;

import {
  captureReloadableContextServices as captureReloadableContextServicesImpl,
  restoreCapturedContextServices as restoreCapturedContextServicesImpl,
} from "./hostModules/contextServicesSnapshot";

export function captureReloadableContextServices(): Map<string, unknown> {
  return captureReloadableContextServicesImpl();
}

export function restoreCapturedContextServices(captured: Map<string, unknown>): void {
  return restoreCapturedContextServicesImpl(captured);
}

import { scheduleProfileReload, rollbackPiProfile } from "./hostModules/profileReloadTransaction";
export { scheduleProfileReload, rollbackPiProfile };

import {
  reconcileProfileArtifacts,
  discoverProfileRemoteContributions,
  discoverProfileTypertContributions,
} from "./hostModules/profileArtifactReconciler";
export {
  reconcileProfileArtifacts,
  discoverProfileRemoteContributions,
  discoverProfileTypertContributions,
};

export async function reloadProfile(): Promise<void> {
  scheduleProfileReload();
  await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 160));
  await state.profileReloadPromise;
}

import { profilePackages as profilePackagesImpl } from "./hostModules/profile/unifiedPackages";
export async function profilePackages() {
  return profilePackagesImpl();
}

import { installDefaultPiPackages as installDefaultPiPackagesImpl } from "./hostModules/defaultPiPackageInstaller";
export async function installDefaultPiPackages(options?: { force?: boolean }): Promise<DefaultPiPackageResult[]> {
  return installDefaultPiPackagesImpl(options);
}

export async function startProfileWatchers(): Promise<void> {
  return startProfileWatchersImpl(state, () => scheduleProfileReload(), () => profileResourceWatchPaths());
}

import { ElectronHarnessPluginLoader as ElectronHarnessPluginLoaderImpl } from "./hostModules/profile/loader";
const ElectronHarnessPluginLoader = ElectronHarnessPluginLoaderImpl;

import {
  emitPluginEvent as emitPluginEventImpl,
  pluginReadinessSnapshot as pluginReadinessSnapshotImpl,
  pluginReadiness as pluginReadinessImpl,
  pluginLifecycleQueue,

  eventNamespace,
  canonicalEventNamespace,

  clonePayload,
} from "./hostModules/pluginEventBus";

import { bootstrapSessionEventLog } from "./hostModules/bootstrap/sessionEventLog";
import { bootstrapModelRuntime } from "./hostModules/bootstrap/modelRuntime";
import { bootstrapProfileOptions, resolveProfileOptions } from "./hostModules/bootstrap/profileOptions";

import { installMicrokernelHost } from "./hostModules/bootstrap/microkernelHost";
import { installHostModules } from "./hostModules/bootstrap/installHostModules";
import { buildInstallHostModuleDeps } from "./hostModules/bootstrap/installHostModulesDeps";
import { runInitPipeline, type InitPipelineDeps } from "./hostModules/bootstrap/initPipeline";
import { syncWorkbenchScope, __registerDefaultState, __registerDefaultCasdoorStatus } from "./hostModules/workbenchScopeSync";
import { __registerDefaultState as __registerDefaultDshState } from "./hostModules/dshBridgeHelpers";
import { buildInitPipelineDeps } from "./hostModules/bootstrap/initPipelineBuilder";

import { wireForwardedEvents } from "./hostModules/bootstrap/wireForwardedEvents";
import { setupProfileOptions } from "./hostModules/bootstrap/profileOptionsSetup";
import { initPluginLoader } from "./hostModules/bootstrap/initPluginLoader";
import { initDeepSeek } from "./hostModules/bootstrap/initDeepseek";
import { computeActiveAdapterIds } from "./hostModules/bootstrap/computeActiveAdapterIds";
import { initSession } from "./hostModules/bootstrap/initSession";
import { createJobsRegistry } from "./hostModules/bootstrap/jobsRegistry";
import { buildAgentHostFacade } from "./hostModules/bootstrap/buildAgentHostFacade";
import type { InstallHostModuleDomainInput, InstallHostModuleDepsWithDomains } from "./hostModules/bootstrap/installHostModules";

import { buildSessionEventSubscriber } from "./hostModules/bootstrap/handleSessionEvent";
import type { HandleSessionEventDeps } from "./hostModules/bootstrap/handleSessionEvent";
import { injectSystemPromptSections } from "./hostModules/bootstrap/injectSystemPromptSections";
import { provideRpcUiContext } from "./hostModules/bootstrap/provideRpcUiContext";
import { wireContextServices, type WireContextServicesDeps } from "./hostModules/bootstrap/wireContextServices";
import type { ProvideRpcUiContextDeps } from "./hostModules/bootstrap/provideRpcUiContext";
import { wireDshServices, type WireDshServicesDeps } from "./hostModules/bootstrap/wireDshServices";
import { initProfile } from "./hostModules/bootstrap/initProfile";
export function emitPluginEvent(type: string, payload: unknown) { return emitPluginEventImpl(type, payload); }
export { pluginLifecycleQueue } from "./hostModules/pluginEventBus";

import {
  selectedProfileDirectory as selectedProfileDirectoryImpl,
  createPiToolExtension as createPiToolExtensionImpl,
  sessionPresetSelection as sessionPresetSelectionImpl,
} from "./hostModules/presetHelpers";

function selectedProfileDirectory(): string {
  return selectedProfileDirectoryImpl();
}

function createPiToolExtension(): ExtensionFactory {
  return createPiToolExtensionImpl();
}

async function sessionPresetSelection(sessionPath?: string | null): Promise<string | null | undefined> {
  return sessionPresetSelectionImpl(sessionPath);
}

import { mountConfiguredAgentPreset, selectAgentPreset } from "./hostModules/agentPresetRuntime";
export { mountConfiguredAgentPreset, selectAgentPreset };

export function modelFacingPresetTools(): ToolDefinition[] {
  return state.presetSessionRuntime?.modelFacingTools ?? state.toolRegistry.list();
}

import {
  createSubagentResourceLoader as createSubagentResourceLoaderImpl,
  createPiPlanModeFactory as createPiPlanModeFactoryImpl,
} from "./hostModules/presetHelpers";

export async function createSubagentResourceLoader(cwd: string): Promise<DefaultResourceLoader | undefined> {
  return createSubagentResourceLoaderImpl(cwd);
}

function createPiPlanModeFactory(): ExtensionFactory {
  return createPiPlanModeFactoryImpl();
}

import { configurePiExtensions, reportPiExtensionErrors } from "./hostModules/piExtensionConfigure";
export { configurePiExtensions, reportPiExtensionErrors };

import {
  requestHookPermission as requestHookPermissionImpl,
} from "./hostModules/hookPermission";
async function requestHookPermission(title: string, message: string, request?: HookPermissionRequest) { return requestHookPermissionImpl(title, message, request); }

const installMicrokernelDepsClosures = {
  state, piHome, isPathWithin, piSessionDir, toModuleUrl, emitPluginEvent, emitRendererEvent,
  listAllPiSessions, persistedSessionPath, enqueueLifecycle, lifecycleAppendQueues,
  initialize, rebindSession, dispose: dispose(enqueueLifecycle), piRuntimeCoordinator, piSessionRuntime,
  publicQueueItems, workspaceRegistry, readModelsConfig: readModelsConfigImpl,
  canonicalEventNamespace, eventNamespace, createSubagentResourceLoader,
  createTaskAwareTool, modelFacingPresetTools, runHookPoint,
  profileArtifactModuleUrl, profilePackages, pluginLifecycleQueue,
  setProfilePiResourcePaths, refreshMarketplacePiResourcePaths, sessionPresetSelection,
  provideRpcUiContext, questionAnswer, createNinIDERpcUiContext, requestHookPermission,
  createPiToolExtension, sessionHasConversation,
  capturePiProfileSnapshot, restorePiProfileSnapshot,
  captureDeepSeekCapabilityServices, restoreDeepSeekCapabilityServices,
  materializeNinIDEProfile, createNinIDEProfile, composePluginPatches,
  syncDeepSeekCordisRuntime, deepSeekCoreRuntimeEntries, reloadMcp: () => reloadMcpImpl(state),
  syncMarketplacePiExtensionStatusesImpl, startProfileWatchers, readOverridePatches,
  runtimeProfileBundle, reconcileProfileArtifacts, configurePiExtensionsImpl: configurePiExtensions,
  reportPiExtensionErrors, captureReloadableContextServices,
  restoreCapturedContextServices, rollbackPiProfile, scheduleProfileReload,
  artifactPackageJsonByName, discoverRendererPluginManifest,

  discoverRemoteManifest: () => discoverProfileRemoteContributionsImpl(state, profileArtifactModuleUrl),
  promptImpl, abortImpl, listSessionsImpl, listSubagentChildrenImpl,
  promptSubagentImpl, interruptSubagentImpl, ensureContinuableSubagentImpl,
  setModel: setModelImpl, getSession: getSessionImpl, getModel: getModelImpl,
  setThinkingLevel: setThinkingLevelImpl, promptContent: promptContentImpl,
  onEvent: onEventImpl, prompt: promptImpl, abort: abortImpl,
  persistPiSessionHeaderImpl, stopProfileWatchers,
  disposeProfileTypertRegistrations, disposeActiveHookProcesses,
  drainActiveHookProcesses, permissionBridge: agentPermissionBridge,
};
const buildMicrokernelHostDeps = (): InstallHostModuleDepsWithDomains => buildInstallHostModuleDeps(installMicrokernelDepsClosures);

queueMicrotask(() => {
  installHostModules(state, {
    profile: buildMicrokernelHostDeps().profile,
    session: buildMicrokernelHostDeps().session,
    plugin: buildMicrokernelHostDeps().plugin,
    runtime: buildMicrokernelHostDeps().runtime,
    state,
  });
});

let initializeInFlight: Promise<void> | null = null;
export async function initialize(opts?: { cwd?: string; sessionPath?: string; force?: boolean }): Promise<void> {

  while (initializeInFlight) {
    try { await initializeInFlight; } catch {   }
  }
  let releaseInFlight!: () => void;
  initializeInFlight = new Promise<void>((r) => { releaseInFlight = r; });
  try {
    if (!opts?.force && state.session && (!opts?.cwd || opts.cwd === state.cwd)
      && (!opts?.sessionPath || isCurrentSessionPath(opts.sessionPath, opts.cwd))) return;
    if (state.session && !piSessionRuntime.hasBusySession()) await disposeInternal();
    const cwd = opts?.cwd ?? process.cwd();
  await runInitPipeline(buildInitPipelineDeps({
    state,
    cwd,
    piHome,
    isPathWithin,
    piSessionDir,
    emitPluginEvent,
    emitRendererEvent,
    piSessionRuntime,
    installMicrokernelHost: (deps) => installMicrokernelHost(state, deps),
    getMicrokernelHostDeps: buildMicrokernelHostDeps,
    ninIDECorePlugin,
    baseUrl: import.meta.url,
    reportPiExtensionErrors,
    listPlugins,
  }, { sessionPath: opts?.sessionPath }));
  } finally {
    releaseInFlight();
    initializeInFlight = null;
  }
}
import { init } from "./hostModules/bootstrap/lifecyclePublic";
export { init } from "./hostModules/bootstrap/lifecyclePublic";

function waitUntilReady(): Promise<void> {
  if (state.modelRuntime && state.context && state.session) return Promise.resolve();
  return getInitialisationPromise() ?? init();
}

import { rebindSession } from "./hostModules/bootstrap/lifecyclePublic";
export { rebindSession } from "./hostModules/bootstrap/lifecyclePublic";

import { disposeInternal } from "./hostModules/disposeInternal";

import { dispose } from "./hostModules/bootstrap/lifecyclePublic";
export { dispose } from "./hostModules/bootstrap/lifecyclePublic";

import { bindRendererEventEmitter, emitRendererEvent } from "./hostModules/bootstrap/lifecyclePublic";
export { bindRendererEventEmitter, emitRendererEvent } from "./hostModules/bootstrap/lifecyclePublic";

import { telemetrySink } from "./hostModules/bootstrap/lifecyclePublic";
export { telemetrySink } from "./hostModules/bootstrap/lifecyclePublic";

import { assistantMessageText, createTeamRunner } from "./hostModules/bootstrap/lifecyclePublic";
export { assistantMessageText, createTeamRunner } from "./hostModules/bootstrap/lifecyclePublic";
import { resolveUiRequest } from "./hostModules/bootstrap/lifecyclePublic";
export { resolveUiRequest } from "./hostModules/bootstrap/lifecyclePublic";

function extensionsBound() { return state.extensionsBound; }

async function createDeepSeekAgentRuntime(options: {
  sessionId: string;
  cwd?: string;
  parentSession?: string;
  provider?: string;
  model?: string;
  maxTokens?: number;
  seed?: readonly unknown[];
  toolHooks?: DeepSeekPiToolHooks;
  signal?: AbortSignal;
  resume?: boolean;
}): Promise<DeepSeekPiAgentRuntime> {
  return (options.resume ? resumeDeepSeekAgentImpl : createDeepSeekAgentImpl)(options);
}

function formatBranchSummaryText(
  messages: ReadonlyArray<{ role?: string; content?: unknown }>,
  options?: { maxTotal?: number; maxUser?: number; maxAssistant?: number },
): string | null {
  return formatBranchSummaryTextImpl(messages, options);
}

async function inspirationGenerate(category: string, count: number, cwd?: string): Promise<{ sessionId: string; category: string; count: number }> {
  return inspirationGenerateImpl(category, count, cwd);
}

export const readModelsConfig = readModelsConfigImpl;
const saveProvider = saveProviderImpl;
const saveModel = saveModelImpl;
const deleteModel = deleteModelImpl;
const deleteProvider = deleteProviderImpl;
installModelConfig({ state, piHome });

function getHarnessCursorStore(): HarnessCursorStore {
  return getHarnessCursorStoreImpl();
}

function getToolRegistry(): PiToolRegistry {
  return state.toolRegistry;
}

function listPlugins(): PluginStatus[] {
  return state.loader?.list() ?? [];
}

import {
  sessionBaselines as sessionBaselinesImpl,
  sessionProjectionBaseline as sessionProjectionBaselineImpl,
} from "./hostModules/sessionProjection";

function enqueuePluginStateTransaction<T>(
  kind: "plugin-enable" | "plugin-config" | "plugin-reset",
  target: string,
  operation: (transaction: PluginTransactionContext) => Promise<T>,
): Promise<T> {
  return enqueuePluginStateTransactionImpl(kind, target, operation);
}

export async function discoverRendererPluginManifest(): Promise<RendererPluginManifestEntry[]> {
  return discoverRendererPluginManifestImpl(state, profileArtifactModuleUrl);
}

async function discoverRendererPluginManifestUncached(): Promise<RendererPluginManifestEntry[]> {
  return discoverRendererPluginManifestUncachedImpl(state, profileArtifactModuleUrl);
}

async function listRendererPluginEntries(): Promise<RendererPluginManifestEntry[]> {
  return listRendererPluginEntriesImpl(state, discoverRendererPluginManifest);
}

async function rendererPluginBootGraph(): Promise<RendererPluginBootGraph> {
  return rendererPluginBootGraphImpl(state, discoverRendererPluginManifest);
}

async function resolveRendererPluginModule(moduleKey: string): Promise<string> {
  return resolveRendererPluginModuleImpl(state, moduleKey, discoverRendererPluginManifest);
}

import {
  newSession as newSessionImpl,
  ensureNewSession as ensureNewSessionImpl,
} from "./hostModules/sessionSwap";
async function newSession(cwd: string, modelId?: string, options?: { traceId?: string; sessionId?: string }): Promise<{ sessionId?: string; sessionFile?: string; cwd: string; model?: { provider?: string; id?: string } }> {
  return newSessionImpl(cwd, modelId, options);
}
async function ensureNewSession(cwd: string, modelId?: string, options?: { traceId?: string }): Promise<{ sessionId?: string; sessionFile?: string; cwd: string; model?: { provider?: string; id?: string } }> {
  return ensureNewSessionImpl(cwd, modelId, options);
}
export function reportActivePluginTransaction(
  transactionId: string,
  surface: string,
  details?: Record<string, unknown>,
): { ok: true; transactionId: string; surface: string } | { ok: false; error: string } {
  return reportActivePluginTransactionImpl(transactionId, surface, details);
}

export function listActivePluginTransactions(): Array<{ transactionId: string; kind: string; target: string; requiredReceipts: readonly string[] }> {
  return listActivePluginTransactionsImpl();
}

export const agentHost = buildAgentHostFacade({

  getContext: () => state.context,
  listAgentPresets: (cwd?: string | null) => piResources.listAgentPresets(cwd ?? state.cwd),
  currentAgentPreset: () => state.presetSessionRuntime?.id ?? null,
  listTools: () => state.toolRegistry.list().map((tool) => ({ name: tool.name, label: tool.label, description: tool.description })),
  readSessionEntries: async (sessionId: string) => {
    const active = state.resolveSession?.(sessionId) ?? (state.session?.sessionId === sessionId ? state.session : null);
    if (active) return active.sessionManager.getEntries();
    return readPersistedSessionEntriesImpl(sessionId);
  },
  registerRemote: (contribution: unknown) => state.remoteDispatcher.register(serializeRemoteContribution(contribution), remoteServiceContext()),
  unregisterRemote: (packageName: unknown) => state.remoteDispatcher.unregister(packageName as string),
   
  init,
  waitUntilReady,
  dispose,
  getSession: getSessionImpl,
  getSessionCwd: (sessionId?: string) => {
    const active = (sessionId && state.resolveSession?.(sessionId)) || state.session;
    return (active as { cwd?: string } | null)?.cwd ?? state.cwd ?? process.cwd();
  },
  extensionsBound,
  onEvent: onEventImpl,
  onPluginEvent: onPluginEventImpl,
  prompt: promptImpl,
  promptContent: promptContentImpl,
  steer: steerImpl,
  followUp: followUpImpl,
  abort: abortImpl,
  setModel: setModelImpl,
  setThinkingLevel: setThinkingLevelImpl,
  getModel: getModelImpl,
  getModelRuntime: getModelRuntimeImpl,
  getCwd: getCwdImpl,
  selectAgentPreset,
  authStatus: authStatusImpl,
  providerCatalog: providerCatalogImpl,
  listPlugins,
  pluginInventory: listPluginInventoryImpl,
  pluginSnapshot: pluginSnapshotImpl,
  pluginEvents: pluginEventsImpl,
  pluginEventLogCursor: pluginEventLogCursorImpl,
  setPluginEnabled: setPluginEnabledImpl,
  reloadPlugin: reloadPluginImpl,
  reloadPiExtensions: reloadPiExtensionsImpl,
  updateExtensionPolicy: updateExtensionPolicyImpl,
  reloadPiRuntime: reloadPiRuntimeImpl,
  updatePluginConfig: updatePluginConfigImpl,
  getStoredPluginState: () => getStoredPluginStateImpl(state),
  resetPluginState: resetPluginStateImpl,
  getToolRegistry,
  profilePackages,
  installDefaultPiPackages,
  installProfileBundle: installProfileBundleImpl,
  removeProfileBundle: removeProfileBundleImpl,
  listRendererPluginEntries,
  rendererPluginBootGraph,
  resolveRendererPluginModule,
  listProfileRemoteContributions,
  ensureTypertReady,
  newSession,
  ensureNewSession,
  loadSession: loadSessionImpl,
  sessionInfo: sessionInfoImpl,
  sessionUsage: sessionUsageImpl,

  sessionFile: sessionFileResultImpl,
  rewindSession: rewindSessionImpl,
  restoreSingleFile: (
    sessionId: string,
    filePath: string,
    options?: { cwd?: string; toolCallIds?: readonly string[] },
  ) => restoreSingleFileSnapshotImpl(state, sessionId, filePath, options),
  acceptFiles: (
    sessionId: string,
    filePath?: string,
    options?: {
      cwd?: string;
      toolCallIds?: readonly string[];
      files?: ReadonlyArray<{ filePath: string; toolCallIds?: readonly string[] }>;
    },
  ) => acceptFileSnapshotsImpl(state, sessionId, filePath, options),
  listFileDecisions: (sessionId: string, cwd?: string) =>
    listFileDecisionsImpl(state, sessionId, cwd),
  reloadMcp: () => reloadMcpImpl(state),
  authorizeMcp: (serverName, signal) => authorizeMcpImpl(state, serverName, signal),
  cancelMcpAuthorization: (serverName) => cancelMcpAuthorizationImpl(state, serverName),
  mcpStatus: () => mcpStatusImpl(state),
  mcpCapabilityGovernance: () => mcpCapabilityGovernanceImpl(state),
  resolveUiRequest,
  renameSession: renameSessionImpl,
  deleteSession: deleteSessionImpl,
  setSessionPinned: setSessionPinnedImpl,
  setSessionArchived: setSessionArchivedImpl,
  setAllArchived: setAllArchivedImpl,
  setSessionExpert: setSessionExpertImpl,
  clearSessionMetadata: clearSessionMetadataImpl,
  saveProvider: saveProviderImpl,
  saveModel: saveModelImpl,
  deleteProvider: deleteProviderImpl,
  deleteModel: deleteModelImpl,
  listSessions: listSessionsImpl,
  listWorkspaces,
  createWorkspace,
  renameWorkspace,
  deleteWorkspace,
  insertWorkspaceBefore,
  insertWorkspaceSessionBefore,
  archiveWorkspaceSession,
  invokeRemote,
  deepSeekCordisSnapshot,
  deepSeekPiBridgeDescription,
  invokeDeepSeekCordis,
  invokeConnection,
  sessionBaselines: sessionBaselinesImpl,
  sessionProjectionBaseline: sessionProjectionBaselineImpl,
  listCommands: listCommandsImpl,
  listSkills: listSkillsImpl,
  resourceInventory: resourceInventoryImpl,
  pluginReadiness: pluginReadinessImpl,
  listRunningTasks: listRunningTasksImpl,
  listSubagentChildren: listSubagentChildrenImpl,
  listSessionJobs: listSessionJobsImpl,
  subagentHistory: subagentHistoryImpl,
  promptSubagent: promptSubagentImpl,
  interruptSubagent: interruptSubagentImpl,
  killTask: killTaskImpl,
  inspirationGenerate,
  getHarnessSessionCursors: getHarnessSessionCursorsImpl,
  setHarnessSessionCursors: setHarnessSessionCursorsImpl,
  getHarnessResumeToken: getHarnessResumeTokenImpl,
  setHarnessResumeToken: setHarnessResumeTokenImpl,
  updateSessionQueue: updateSessionQueueImpl,
  readSessionAttachment: readSessionAttachmentImpl,
  reportActivePluginTransaction,
  listActivePluginTransactions,

  syncWorkbenchScope,
  bindCurrentSessionToTenant: () => bindCurrentSessionToTenant(),

  compact,
  setAutoCompaction,
  setAutoRetry,
  abortRetry: abortRetryFn,
  abortBash: abortBashFn,
  setSteeringMode: setSteeringModeFn,
  setFollowUpMode: setFollowUpModeFn,
  getSessionStats: getSessionStatsFn,
  getAvailableThinkingLevels: getAvailableThinkingLevelsFn,
  forkSession: forkSessionFn,
  getSessionTree: getSessionTreeFn,
  getCompactionSettings: getCompactionSettingsFn,
});

import { installQuitGate } from "./hostModules/lifecycle/quitGate";
import { quitGateState } from "./hostModules/bootstrap/installHostModules";
import {
  evaluateFilesystemCapabilityPolicy as evaluateFilesystemCapabilityPolicyImpl,
  DEFAULT_FILESYSTEM_POLICY as DEFAULT_FILESYSTEM_POLICY_IMPL,
  type FilesystemCapabilityPolicy as FilesystemCapabilityPolicyImpl,
} from "./hostModules/bootstrap/filesystemCapabilityPolicy";

export type { AgentSession };

quitGateState.quitGateInstalled = true;

installQuitGate({
  listActiveTasks: listRunningTasksImpl as () => import("./hostModules/lifecycle/quitTaskPolicy").HarnessTaskSnapshot[],
  killTask: killTaskImpl,
  dispose: dispose(enqueueLifecycle),
  getMainWindow: () => BrowserWindow.getAllWindows()[0] ?? null,
});

export const evaluateFilesystemCapabilityPolicy = evaluateFilesystemCapabilityPolicyImpl;
export const DEFAULT_FILESYSTEM_POLICY = DEFAULT_FILESYSTEM_POLICY_IMPL;
export type FilesystemCapabilityPolicy = FilesystemCapabilityPolicyImpl;
