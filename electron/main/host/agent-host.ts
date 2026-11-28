import { app, shell, BrowserWindow } from "electron";
import { readFile, writeFile, mkdir, rename, rm, unlink, readdir, stat, open } from "node:fs/promises";
import { homedir } from "node:os";
import { casdoorAuth } from "../casdoor/casdoor-auth";
import { randomUUID } from "node:crypto";
import { resolve, join, dirname, basename } from "node:path";
 
 
 
 
import { piHome, isPathWithin, piSessionDir } from "./host-modules/_host-paths";
export { piHome, isPathWithin, piSessionDir };

 
import { buildPluginLifecycleFacade } from "./host-modules/facade/plugin-lifecycle-facade";
import { buildProfileFacade } from "./host-modules/facade/profile-facade";
import { buildSessionLifecycleFacade } from "./host-modules/facade/session-lifecycle-facade";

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
import { createPiPlanModeExtension } from "./pi-plan-mode";
import { formatBranchSummaryText as formatBranchSummaryTextExport } from "./branch-summary-format";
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
import * as ninIDECorePlugin from "./ninide-core-plugin";
import { getActiveHarnessServer } from "../harness/harness-server";
import { writePromptHistory } from "./pi-resources";
import * as piResources from "./pi-resources";
import { discoveredPiPackagePaths } from "./pi-extension-discovery";
import { createMainTelemetrySink, type NinIDETelemetrySink } from "./pi-telemetry-bridge";
import { createStdoutSpanExporter } from "./pi-telemetry-span-tree";
import type { TeamMemberInput, TeamRunner } from "@ninide/team-team";
import { createTaskAwareTool, harnessToolErrorResult, harnessToolFailureResult, normalizeHarnessPostResult } from "../task-aware-tool";
import {
  type ProviderRegistryRecord,
  type ProviderRegistrySource,
} from "./agent-host-provider-registry";
import type { ProviderInventoryEntry } from "./agent-host-provider-registry";


import { createPiHooksExtension, DefaultHookShellRunner, discoverHookConfigs, disposeActiveHookProcesses, drainActiveHookProcesses, hookConfigDiagnostics, hookConfigSummary, runHookPoint, type HookRuntimeConfig, type HookShellRunner } from "./agent-hooks";
import { authorizeMcpServer } from "../mcp-authorization";
import { projectMcpCapabilityGovernance } from "../mcp-capability-governance";
import { emitContextEvent, emitPiSessionEvent } from "./pi-event-bridge";
import { bindCapabilityEventBridge } from "../capability-event-bridge";
import { DeepSeekTypertService, type DeepSeekPiAgentRuntime, type DeepSeekPiToolHooks, type DeepSeekToolDecision, type DeepSeekToolExecution } from "../deepseek/deepseek-runtime";
import { DeepSeekCordisRuntime, type DeepSeekCordisInvocation, type DeepSeekCordisPluginEntry, type DeepSeekCordisRuntimeSnapshot } from "@ninide/plugin-host";
import {
  ensureContinuableSubagent as ensureContinuableSubagentImpl,
  type ContinuableSubagentRecord,
} from "./host-modules/deepseek/agent-runtime";
import { SessionEventLog, type SessionEventRecord } from "../session/session-event-log";
import { RemoteDispatcher } from "../harness/remote-dispatch";
import { serializeRemoteContribution } from "@ninide/plugin-host";
import {
  normalizePublishedRemoteContribution as normalizePublishedRemoteContributionPure,
  disposeProfileTypertRegistrations,
  type ProfileTypertRegistration,
} from "./host-modules/profile/contributions-pure";
import {
  discoverRendererPluginManifest as discoverRendererPluginManifestImpl,
  discoverRendererPluginManifestUncached as discoverRendererPluginManifestUncachedImpl,
} from "./host-modules/profile/renderer-manifest";
import {
  discoverProfileRemoteContributionsImpl,
} from "./host-modules/profile/remote-contributions";
import {
  startProfileWatchers as startProfileWatchersImpl,
  stopProfileWatchers as stopProfileWatchersImpl,
} from "./host-modules/profile/watchers";
import { syncMarketplacePiExtensionStatuses as syncMarketplacePiExtensionStatusesImpl } from "./host-modules/profile/marketplace-status";
import {
  applyPiExtensionOverrides,
  builtinPiExtensionFactories,
  describeCompatibilityAdapterCommandsMarkdown,
  mergePiExtensionStatuses,
  piExtensionsResolvedPayload,
  resolvePiExtensions,
  type PiExtensionResolutionOptions,
  type PiExtensionStatus,
} from "./pi-extensions";
import { createProfileArtifactResolvers, discoverProfilePackageJsons, toModuleUrl } from "./profile-artifact-resolution";
import { createNinIDERpcUiContext } from "./pi-rpc-ui-context";
import { resolvePermissionAction, type PermissionRule } from "@ninide/auth-permission";
import { agentPermissionBridge } from "./agent-permission-bridge";
import type { HookPermissionDecision, HookPermissionRequest } from "./agent-hooks";
import type { DeepSeekWorkspace, DeepSeekWorkspaceId } from "../deepseek/deepseek-runtime";
import { WorkspaceOrderInvalidError } from "../deepseek/deepseek-runtime";
import { markPluginTransactionRolledBack, PluginLifecycleQueue, type PluginTransactionContext } from "./plugin-lifecycle";
import { PiRuntimeCoordinator } from "./pi-runtime-coordinator";
import { PiSessionRuntime } from "./pi-session-runtime";
import { SessionAttachmentStore, type StoredSessionAttachment } from "../session/session-attachments";
 
 
 
import { DEEPSEEK_PI_BRIDGE_PROTOCOL, DEEPSEEK_PI_CAPABILITIES } from "./host-modules/dsh-bridge-helpers";
import { PresetSessionRuntime } from "./preset-session-runtime";
import { resolveAgentPresetSelection, sessionHasConversation } from "./agent-preset-selection";
import { createTerminalService, type TerminalRuntime } from "../deepseek/terminal-runtime";
import { SandboxPolicyService, SandboxRuntime, SubprocessRuntime } from "../deepseek/subprocess-runtime";
import { lifecycleEntry, lifecycleEvent, lifecycleRevisionFromEntries, NINIDE_LIFECYCLE_CUSTOM_TYPE, type NinIDELifecycleEvent } from "@ninide/core-session/lifecycle";
import { generateTraceId } from "@ninide/logging-shared";
import { hostReceived as hostReceivedLog, hostDispatched as hostDispatchedLog, hostFailed as hostFailedLog } from "./agent-host-log";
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
} from "./host-modules/_state-shape";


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
  getSession: () => AgentSession | null;
  subscribe: (handler: EventHandler) => () => void;
  prompt: (text: string) => Promise<void>;
  promptContent: (content: readonly PiPromptContentPart[], mode?: "queue" | "steer") => Promise<{ itemId?: string }>;
  abort: () => Promise<void>;
  setModel: (modelId: string) => Promise<void>;
  setThinkingLevel: (level: NinIDEThinkingLevel) => Promise<NinIDEThinkingLevel>;
}

export type PiPromptContentPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: string; data: string; name?: string };

export interface PiAgentRuntime {
	readonly tools: PiToolRegistry;
	getSession(): AgentSession | null;
	getModel(): Model<any> | undefined;
	prompt(text: string): Promise<void>;
	abort(): Promise<void>;
	setModel(modelId: string): Promise<void>;
	onEvent(handler: EventHandler): () => void;
}

export type { AgentHostState } from "./host-modules/_state-shape";
 
 
import { buildSessionCapabilityWrappers } from "./host-modules/bootstrap/session-capability-wrappers";
import { createDefaultAgentHostState } from "./host-modules/_default-state";


import { registerLifecycleDefaultState } from "./host-modules/bootstrap/lifecycle-public";
import { installInitOrchestration } from "./host-modules/init-orchestration";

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

 




import { publicQueueItems as publicQueueItemsImpl } from "./host-modules/session-queue-items";
export function publicQueueItems(activeSession: AgentSession | null): readonly unknown[] {
  return publicQueueItemsImpl(activeSession);
}

 
 
 
 
import { paginateHistoryEntries as paginateHistoryEntriesImpl } from "./host-modules/pagination";
export const paginateHistoryEntries = paginateHistoryEntriesImpl;

 
 
 
 
 
 
import {
  enqueueLifecycle as enqueueLifecycleImpl,
  getInitialisationPromise,
  setInitialisationPromise,
} from "./host-modules/lifecycle";
const enqueueLifecycle = enqueueLifecycleImpl;
void getInitialisationPromise;
void setInitialisationPromise;

 
 
 
 
 
 
import {
  capturePiProfileSnapshot as capturePiProfileSnapshotImpl,
  restorePiProfileSnapshot as restorePiProfileSnapshotImpl,
  type PiProfileSnapshot,
} from "./host-modules/profile/snapshot";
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
} from "./host-modules/models-config";

 



 
 
 
 
 




import {
  questionAnswer as questionAnswerImpl,
  deepSeekCordisSnapshot as deepSeekCordisSnapshotImplFn,
  deepSeekPiBridgeDescription as deepSeekPiBridgeDescriptionImplFn,
  invokeDeepSeekCordis as invokeDeepSeekCordisImplFn,
} from "./host-modules/dsh-bridge-helpers";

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
} from "./host-modules/deepseek/bridge";

 
 
 
 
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
} from "./host-modules/harness-cursors";

 
 
 
import {
  reloadMcp as reloadMcpImpl,
  runMcpAuthorization as runMcpAuthorizationImpl,
  authorizeMcp as authorizeMcpImpl,
  cancelMcpAuthorization as cancelMcpAuthorizationImpl,
  mcpStatus as mcpStatusImpl,
  mcpCapabilityGovernance as mcpCapabilityGovernanceImpl,
} from "./host-modules/mcp-runtime";

 
 
 
 
import {
  createDeepSeekPiToolPlugin,
  syncDeepSeekCordisRuntime,
  deepSeekCoreRuntimeEntries,
  filterPublishedCoreBundle,
  allowDeepSeekCordisInvocation,
  isDeepSeekCorePackage,
  currentSessionProjection,
} from "./host-modules/deepseek/cordis-runtime";

 
 
 
 
 
import { composeHostRunnerEntries } from "./host-modules/deepseek/host-runner-entries";

 
 
 
 
 
 
 
 
 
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
} from "./host-modules/workbench-scope";

 
 
 
 
 
 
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
} from "./host-modules/agent-prompt";

 
 
 
 
 
import {
  setModel as setModelImpl,
  setThinkingLevel as setThinkingLevelImpl,
  getModel as getModelImpl,
  getModelRuntime as getModelRuntimeImpl,
  getCwd as getCwdImpl,
  authStatus as authStatusImpl,
  providerCatalog as providerCatalogImpl,
} from "./host-modules/agent-model";

 
 
 
 
 
 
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
} from "./host-modules/session-store";

 
 
 
 
import {
  listSessions as listSessionsImpl,
  updateSessionMetadata as updateSessionMetadataImpl,
  clearSessionMetadata as clearSessionMetadataImpl,
  setSessionArchived as setSessionArchivedImpl,
  setAllArchived as setAllArchivedImpl,
  setSessionExpert as setSessionExpertImpl,
  setSessionPinned as setSessionPinnedImpl,
} from "./host-modules/session-metadata";

 
 
 
 
 
import {
  captureFileSnapshot as captureFileSnapshotImpl,
} from "./host-modules/rewind-snapshot";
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
} from "./host-modules/subagent-runtime";
export type { HarnessSubagentEntry, HarnessJobView } from "./host-modules/subagent-runtime";

 
 
 
 
 
 
 
import {
  pluginSnapshot as pluginSnapshotImpl,
  pluginEvents as pluginEventsImpl,
  pluginEventLogCursor as pluginEventLogCursorImpl,
  reportActivePluginTransaction as reportActivePluginTransactionImpl,
  listActivePluginTransactions as listActivePluginTransactionsImpl,
} from "./host-modules/plugin-state";
const pluginSnapshot = () => pluginSnapshotImpl();
const pluginEvents = (query?: any) => pluginEventsImpl(query);
const pluginEventLogCursor = (query?: any) => pluginEventLogCursorImpl(query);

 
 
 
 
 
import {
  getStoredPluginState as getStoredPluginStateImpl,
  listRendererPluginEntries as listRendererPluginEntriesImpl,
  rendererPluginBootGraph as rendererPluginBootGraphImpl,
  resolveRendererPluginModule as resolveRendererPluginModuleImpl,
} from "./host-modules/plugin-runtime";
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
} from "./host-modules/plugin-mutations";
import {
  reserveDeepSeekAgent as reserveDeepSeekAgentImpl,
  reserveDeepSeekPreparation as reserveDeepSeekPreparationImpl,
  createDeepSeekAgent as createDeepSeekAgentImpl,
  resumeDeepSeekAgent as resumeDeepSeekAgentImpl,
} from "./host-modules/deepseek/agent-runtime";

 
 
 
 
 
 
 
 
 
 
 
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
} from "./host-modules/session-store";

 
 
 
import {
  overridePatchPath as overridePatchPathImpl,
  readOverridePatches,
} from "./host-modules/profile/override-patches";
import {
  marketplaceBundles as marketplaceBundlesImpl,
  runtimeProfileBundle,
  mergePluginBundles as mergePluginBundlesImpl,
} from "./host-modules/profile/bundles";

export async function invokeConnection(
	method: string,
	payload: unknown,
	request: import("../deepseek/deepseek-runtime").DeepSeekConnectionDispatchContext = { authority: "loopback" },
): Promise<{ handled: boolean; value?: unknown }> {
	const connection = state.context?.get("connection") as { dispatch?: (method: string, payload: unknown, signal: AbortSignal, request: import("../deepseek/deepseek-runtime").DeepSeekConnectionDispatchContext) => Promise<{ handled: boolean; value?: unknown }> } | undefined;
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
} from "./host-modules/profile/resource-paths";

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

 



import { refreshPiExtensions as refreshPiExtensionsImpl } from "./host-modules/pi-runtime-refresh";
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
} from "./host-modules/pi-runtime-factories";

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
} from "./host-modules/profile/paths";
 
 
 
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
} from "./host-modules/context-services-snapshot";

export function captureReloadableContextServices(): Map<string, unknown> {
  return captureReloadableContextServicesImpl();
}

export function restoreCapturedContextServices(captured: Map<string, unknown>): void {
  return restoreCapturedContextServicesImpl(captured);
}
 
 
 
 
 
import { scheduleProfileReload, rollbackPiProfile } from "./host-modules/profile-reload-transaction";
export { scheduleProfileReload, rollbackPiProfile };
 




import {
  reconcileProfileArtifacts,
  discoverProfileRemoteContributions,
  discoverProfileTypertContributions,
} from "./host-modules/profile-artifact-reconciler";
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

 



import { profilePackages as profilePackagesImpl } from "./host-modules/profile/unified-packages";
export async function profilePackages() {
  return profilePackagesImpl();
}

 







 



import { installDefaultPiPackages as installDefaultPiPackagesImpl } from "./host-modules/default-pi-package-installer";
export async function installDefaultPiPackages(options?: { force?: boolean }): Promise<DefaultPiPackageResult[]> {
  return installDefaultPiPackagesImpl(options);
}

export async function startProfileWatchers(): Promise<void> {
  return startProfileWatchersImpl(state, () => scheduleProfileReload(), () => profileResourceWatchPaths());
}

 
 
 
 
 
import { ElectronHarnessPluginLoader as ElectronHarnessPluginLoaderImpl } from "./host-modules/profile/loader";
const ElectronHarnessPluginLoader = ElectronHarnessPluginLoaderImpl;

 








 

 
 
 
 
import {
  emitPluginEvent as emitPluginEventImpl,
  pluginReadinessSnapshot as pluginReadinessSnapshotImpl,
  pluginReadiness as pluginReadinessImpl,
  pluginLifecycleQueue,
   
   
   
   
  eventNamespace,
  canonicalEventNamespace,
   
   
   
  clonePayload,
} from "./host-modules/plugin-event-bus";

 
 
 
 
 
import { bootstrapSessionEventLog } from "./host-modules/bootstrap/session-event-log";
import { bootstrapModelRuntime } from "./host-modules/bootstrap/model-runtime";
import { bootstrapProfileOptions, resolveProfileOptions } from "./host-modules/bootstrap/profile-options";
 
 
 
import { installMicrokernelHost } from "./host-modules/bootstrap/microkernel-host";
import { installHostModules } from "./host-modules/bootstrap/install-host-modules";
import { buildInstallHostModuleDeps } from "./host-modules/bootstrap/install-host-modules-deps";
import { runInitPipeline, type InitPipelineDeps } from "./host-modules/bootstrap/init-pipeline";
import { syncWorkbenchScope, __registerDefaultState, __registerDefaultCasdoorStatus } from "./host-modules/workbench-scope-sync";
import { __registerDefaultState as __registerDefaultDshState } from "./host-modules/dsh-bridge-helpers";
import { buildInitPipelineDeps } from "./host-modules/bootstrap/init-pipeline-builder";
 
 
import { wireForwardedEvents } from "./host-modules/bootstrap/wire-forwarded-events";
import { setupProfileOptions } from "./host-modules/bootstrap/profile-options-setup";
import { initPluginLoader } from "./host-modules/bootstrap/init-plugin-loader";
import { initDeepSeek } from "./host-modules/bootstrap/init-deepseek";
import { computeActiveAdapterIds } from "./host-modules/bootstrap/compute-active-adapter-ids";
import { initSession } from "./host-modules/bootstrap/init-session";
import { createJobsRegistry } from "./host-modules/bootstrap/jobs-registry";
import { buildAgentHostFacade } from "./host-modules/bootstrap/build-agent-host-facade";
import type { InstallHostModuleDomainInput, InstallHostModuleDepsWithDomains } from "./host-modules/bootstrap/install-host-modules";

import { buildSessionEventSubscriber } from "./host-modules/bootstrap/handle-session-event";
import type { HandleSessionEventDeps } from "./host-modules/bootstrap/handle-session-event";
import { injectSystemPromptSections } from "./host-modules/bootstrap/inject-system-prompt-sections";
import { provideRpcUiContext } from "./host-modules/bootstrap/provide-rpc-ui-context";
import { wireContextServices, type WireContextServicesDeps } from "./host-modules/bootstrap/wire-context-services";
import type { ProvideRpcUiContextDeps } from "./host-modules/bootstrap/provide-rpc-ui-context";
import { wireDshServices, type WireDshServicesDeps } from "./host-modules/bootstrap/wire-dsh-services";
import { initProfile } from "./host-modules/bootstrap/init-profile";
export function emitPluginEvent(type: string, payload: unknown) { return emitPluginEventImpl(type, payload); }
export { pluginLifecycleQueue } from "./host-modules/plugin-event-bus";

 




import {
  selectedProfileDirectory as selectedProfileDirectoryImpl,
  createPiToolExtension as createPiToolExtensionImpl,
  sessionPresetSelection as sessionPresetSelectionImpl,
} from "./host-modules/preset-helpers";

function selectedProfileDirectory(): string {
  return selectedProfileDirectoryImpl();
}

function createPiToolExtension(): ExtensionFactory {
  return createPiToolExtensionImpl();
}

async function sessionPresetSelection(sessionPath?: string | null): Promise<string | null | undefined> {
  return sessionPresetSelectionImpl(sessionPath);
}
 





import { mountConfiguredAgentPreset, selectAgentPreset } from "./host-modules/agent-preset-runtime";
export { mountConfiguredAgentPreset, selectAgentPreset };


export function modelFacingPresetTools(): ToolDefinition[] {
  return state.presetSessionRuntime?.modelFacingTools ?? state.toolRegistry.list();
}

 



import {
  createSubagentResourceLoader as createSubagentResourceLoaderImpl,
  createPiPlanModeFactory as createPiPlanModeFactoryImpl,
} from "./host-modules/preset-helpers";

export async function createSubagentResourceLoader(cwd: string): Promise<DefaultResourceLoader | undefined> {
  return createSubagentResourceLoaderImpl(cwd);
}

function createPiPlanModeFactory(): ExtensionFactory {
  return createPiPlanModeFactoryImpl();
}

 
 
 
 
 
import { configurePiExtensions, reportPiExtensionErrors } from "./host-modules/pi-extension-configure";
export { configurePiExtensions, reportPiExtensionErrors };

 
 
 
import {
  requestHookPermission as requestHookPermissionImpl,
} from "./host-modules/hook-permission";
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
    if (state.session) await disposeInternal();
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
import { init } from "./host-modules/bootstrap/lifecycle-public";
export { init } from "./host-modules/bootstrap/lifecycle-public";


function waitUntilReady(): Promise<void> {
  if (state.modelRuntime && state.context && state.session) return Promise.resolve();
  return getInitialisationPromise() ?? init();
}

import { rebindSession } from "./host-modules/bootstrap/lifecycle-public";
export { rebindSession } from "./host-modules/bootstrap/lifecycle-public";
 



import { disposeInternal } from "./host-modules/dispose-internal";


import { dispose } from "./host-modules/bootstrap/lifecycle-public";
export { dispose } from "./host-modules/bootstrap/lifecycle-public";

import { bindRendererEventEmitter, emitRendererEvent } from "./host-modules/bootstrap/lifecycle-public";
export { bindRendererEventEmitter, emitRendererEvent } from "./host-modules/bootstrap/lifecycle-public";

 




import { telemetrySink } from "./host-modules/bootstrap/lifecycle-public";
export { telemetrySink } from "./host-modules/bootstrap/lifecycle-public";

import { assistantMessageText, createTeamRunner } from "./host-modules/bootstrap/lifecycle-public";
export { assistantMessageText, createTeamRunner } from "./host-modules/bootstrap/lifecycle-public";
import { resolveUiRequest } from "./host-modules/bootstrap/lifecycle-public";
export { resolveUiRequest } from "./host-modules/bootstrap/lifecycle-public";


 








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
} from "./host-modules/session-projection";


 

 

 

 

 
 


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
} from "./host-modules/session-swap";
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
    if (state.session?.sessionId === sessionId) return state.session.sessionManager.getEntries();
    return readPersistedSessionEntriesImpl(sessionId);
  },
  registerRemote: (contribution: unknown) => state.remoteDispatcher.register(serializeRemoteContribution(contribution), remoteServiceContext()),
  unregisterRemote: (packageName: unknown) => state.remoteDispatcher.unregister(packageName as string),
   
  init,
  waitUntilReady,
  dispose,
  getSession: getSessionImpl,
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


 
 
import { installQuitGate } from "./host-modules/lifecycle/quit-gate";
import { quitGateState } from "./host-modules/bootstrap/install-host-modules";
import {
  evaluateFilesystemCapabilityPolicy as evaluateFilesystemCapabilityPolicyImpl,
  DEFAULT_FILESYSTEM_POLICY as DEFAULT_FILESYSTEM_POLICY_IMPL,
  type FilesystemCapabilityPolicy as FilesystemCapabilityPolicyImpl,
} from "./host-modules/bootstrap/filesystem-capability-policy";

export type { AgentSession };

 
 
 
quitGateState.quitGateInstalled = true;

installQuitGate({
  listActiveTasks: listRunningTasksImpl as () => import("./host-modules/lifecycle/quit-task-policy").HarnessTaskSnapshot[],
  killTask: killTaskImpl,
  dispose: dispose(enqueueLifecycle),
  getMainWindow: () => BrowserWindow.getAllWindows()[0] ?? null,
});

export const evaluateFilesystemCapabilityPolicy = evaluateFilesystemCapabilityPolicyImpl;
export const DEFAULT_FILESYSTEM_POLICY = DEFAULT_FILESYSTEM_POLICY_IMPL;
export type FilesystemCapabilityPolicy = FilesystemCapabilityPolicyImpl;
