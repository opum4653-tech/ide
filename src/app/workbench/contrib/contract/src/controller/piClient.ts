/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ensureRendererRpcChannel, getAgentClient, invoke, listen, openPiStream, resolveRendererRpcInteraction, type UnlistenFn } from "@app/platform/electron-api";
import { createRendererLogger, generateTrace, withTrace } from "@app/logging-renderer";
import type {
  AgentDefaults,
  AgentEntry,
  ExpertCatalog,
  ConnectorCatalog,
  ConnectorCliAuthDoneEvent,
  ConnectorCliAuthLogEvent,
  ConnectorCliAuthResult,
  ConnectorCliAuthUrlEvent,
  ConnectorCliStatus,
  InspirationStarted,
  McpAuthStatusEntry,
  McpAuthTriggerResult,
  McpConfigFile,
  McpRuntimeStatus,
  McpServerEntry,
  McpUpsertRequest,
  PermissionRequest,
  PermissionRule,
  PromptComplete,
  RewindPoint,
  RunningTask,
  SessionTask,
  SearchHit,
  SessionInfoResponse,
  SessionSummary,
  SessionSummaryEvent,
  SessionUpdate,
  SessionUsage,
  SkillCatalog,
  SkillInfo,
  SlashCommand,
  SubagentLiveEvent,
  TurnErrorEvent,
  WorkBuddyImportPreview,
  WorkBuddyImportResult,
  WorkBuddyImportStatus,
} from "@app/shared-types";
import type { EmailProviderDiagnostic } from "@app/capability-email";
export type { EmailProviderDiagnostic } from "@app/capability-email";

export type { McpServerEntry } from "@app/shared-types";
import { getPiBridge } from "./piBridgeClient";

const appLogger = createRendererLogger({
  devMode: ((typeof import.meta !== "undefined" && (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV) || false),
  name: "pi-client",
});

let currentTurnTrace: { traceId?: string; sessionId?: string } = {};

function assertRealSessionId(sessionId: string, op: string): void {

  if (sessionId.startsWith("__pending_")) {
    appLogger.warn("pi.session.placeholder-leaked", {
      msg: "pi.session.placeholder-leaked",
      op,
      sessionId,
      hint: "Sidebar/Topbar should disable while the session is pending; this warning means a UI path bypassed that gate.",
    });
  }
}

function recordReceipt(event: string, payload: { traceId?: string; sessionId?: string; [key: string]: unknown } | undefined) {
  const traceId = payload?.traceId ?? currentTurnTrace.traceId;
  const sessionId = payload?.sessionId ?? currentTurnTrace.sessionId;
  const child = traceId ? withTrace(appLogger, traceId) : appLogger;
  const extras: Record<string, unknown> = {};
  if (sessionId) extras.sessionId = sessionId;
  child.info(`pi.${event}.received`, { msg: `pi.${event}.received`, ...extras });
}

import type { QuestionRequest } from "@app/ui-state/question-store";
import type { PluginReadinessSnapshot, PluginSnapshot, PluginSnapshotRecovery } from "@app/plugin-host";

export * from "./piClientEmail";

export * from "./piClientCollaboration";

export interface AuthStatus {
  ready: boolean;
   
  hasAuthFile: boolean;
   
  reason?: string;
   
  providers: string[];
}

export interface InitResult {
   
  ok: boolean;
  auth: AuthStatus;
   
  cwd: string;
  agentVersion?: string;
   
  defaultModelId?: string;
}

export async function notificationAppend(
  category: string,
  title: string,
  body?: string,
  sessionId?: string,
  level: "info" | "warn" | "error" = "info",
): Promise<void> {
  if (typeof console !== "undefined") {
    const tag = `[${category}]${sessionId ? `(${sessionId})` : ""}`;
    const fn = level === "error" ? console.error : level === "warn" ? console.warn : console.info;
    fn(tag, title, body ?? "");
  }
}

export async function piInit(cwd?: string, options?: { traceId?: string }): Promise<InitResult> {
  const traceId = options?.traceId ?? generateTrace();
  const log = withTrace(appLogger, traceId);
  log.info("pi.init.requested", { msg: "pi.init.requested", cwd: cwd ?? null });
  try {
    const result = await getAgentClient().initialize(cwd, { traceId });
    currentTurnTrace = { traceId, sessionId: undefined };
    log.info("pi.init.dispatched", { msg: "pi.init.dispatched" });
    return { ...result, cwd: result.cwd ?? cwd ?? "" };
  } catch (err) {
    log.error("pi.init.failed", { msg: "pi.init.failed", err: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export async function piAuthStatus(): Promise<AuthStatus> {
  return invoke<AuthStatus>("agent:auth-status");
}

export interface PiAgentPreset {
  id: string;
  trust: "system" | "user";
  path: string;
  name?: string;
  description?: string;
  order?: number;
  broken?: string;
}

export async function piListAgentPresets(cwd?: string): Promise<PiAgentPreset[]> {
  return getAgentClient().listPresets(cwd) as Promise<PiAgentPreset[]>;
}

export async function piCurrentAgentPreset(): Promise<{ id: string | null }> {
  return getAgentClient().currentPreset() as Promise<{ id: string | null }>;
}

export async function piSelectAgentPreset(id: string): Promise<{ id: string; path: string }> {
  return getAgentClient().selectPreset(id) as Promise<{ id: string; path: string }>;
}

export async function piSaveAgentPresetDefault(id?: string): Promise<{ default?: string }> {
  return getAgentClient().savePresetDefault(id) as Promise<{ default?: string }>;
}

export async function piNewSession(cwd: string, modelId?: string, options?: { traceId?: string }): Promise<string> {
  const traceId = options?.traceId ?? generateTrace();
  const log = withTrace(appLogger, traceId);
  log.info("pi.new-session.requested", { msg: "pi.new-session.requested", cwd, modelId });
  try {
    const agent = getAgentClient();
    const result = await agent.newSession(cwd, undefined, { traceId });
    if (!result.sessionId) throw new Error("agent:new-session did not return a session id");
    currentTurnTrace = { traceId, sessionId: result.sessionId };
    if (modelId) await agent.setModel(modelId, result.sessionId, { traceId });
    log.info("pi.new-session.dispatched", { msg: "pi.new-session.dispatched", sessionId: result.sessionId });
    return result.sessionId;
  } catch (err) {
    log.error("pi.new-session.failed", { msg: "pi.new-session.failed", err: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export async function piEnsureNewSession(cwd: string, modelId?: string, options?: { traceId?: string }): Promise<string> {
  const traceId = options?.traceId ?? generateTrace();
  const log = withTrace(appLogger, traceId);
  log.info("pi.ensure-new-session.requested", { msg: "pi.ensure-new-session.requested", cwd, modelId });
  try {
    const result = await invoke<{ sessionId?: string }>("agent:ensure-new-session", { cwd, traceId });
    if (!result.sessionId) throw new Error("agent:ensure-new-session did not return a session id");
    currentTurnTrace = { traceId, sessionId: result.sessionId };
    if (modelId) await invoke("agent:set-model", { sessionId: result.sessionId, modelId, traceId });
    log.info("pi.ensure-new-session.dispatched", { msg: "pi.ensure-new-session.dispatched", sessionId: result.sessionId });
    return result.sessionId;
  } catch (err) {
    log.error("pi.ensure-new-session.failed", { msg: "pi.ensure-new-session.failed", err: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export async function piLoadSession(sessionId: string, cwd: string, options?: { traceId?: string }): Promise<void> {
  const traceId = options?.traceId ?? generateTrace();
  const log = withTrace(appLogger, traceId);
  log.info("pi.load-session.requested", { msg: "pi.load-session.requested", sessionId, cwd });
  try {
    await invoke<void>("agent:load-session", { sessionId, cwd, traceId });
    currentTurnTrace = { traceId, sessionId };
    log.info("pi.load-session.dispatched", { msg: "pi.load-session.dispatched", sessionId });
  } catch (err) {
    log.error("pi.load-session.failed", { msg: "pi.load-session.failed", sessionId, err: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export async function piListSessions(cwd: string): Promise<SessionSummary[]> {
  return invoke<SessionSummary[]>("sessions:list", cwd);
}

export interface WorkspaceInfo {
   
  cwd: string;
   
  sessionCount: number;
   
  lastTitle?: string;
   
  workspaceId?: string;
   
  title?: string;
  path?: string;
  sessionIds?: string[];
  createdAt?: string;
  updatedAt?: string;
  archivedSessionIds?: string[];
}

export interface WorkspaceRegistryResponse {
  items: WorkspaceInfo[];
  archivedSessionIds: string[];
}

export async function piListWorkspaces(): Promise<WorkspaceInfo[]> {
  return invoke<WorkspaceInfo[]>("sessions:list-workspaces");
}

export async function piListWorkspaceRegistry(): Promise<WorkspaceRegistryResponse> {
  return invoke<WorkspaceRegistryResponse>("workspace:list");
}

export async function piCreateWorkspace(path: string, title?: string): Promise<{ workspace: WorkspaceInfo; created: boolean }> {
  return invoke("workspace:create", { path, ...(title === undefined ? {} : { title }) });
}

export async function piRenameWorkspace(workspaceId: string, title: string): Promise<{ workspace: WorkspaceInfo }> {
  return invoke("workspace:rename", { workspaceId, title });
}

export async function piDeleteWorkspace(workspaceId: string): Promise<{ deleted: boolean }> {
  return invoke("workspace:delete", { workspaceId });
}

export async function piReorderWorkspace(workspaceId: string, beforeWorkspaceId?: string): Promise<{ workspaceIds: string[] }> {
  return invoke("workspace:insert-before", { workspaceId, ...(beforeWorkspaceId === undefined ? {} : { beforeWorkspaceId }) });
}

export type WorkspaceAnalysisPhase = "idle" | "analyzing" | "analyzed" | "error";

export interface WorkspaceAnalysisLanguage {
  name: string;
  count: number;
}

export interface WorkspaceGitSummary {
  branch: string;
  dirtyCount: number;
}

export interface WorkspaceAnalysisSnapshot {
  cwd: string;
  phase: WorkspaceAnalysisPhase;
  projectName: string;
  fileCount: number;
  dirCount: number;
  truncated: boolean;
  languages: WorkspaceAnalysisLanguage[];
  packageManager: string | null;
  stack: string[];
  entrypoints: string[];
  git: WorkspaceGitSummary | null;
  durationMs: number;
  analyzedAt?: number;
  error?: string;
}

export async function piAnalyzeWorkspace(cwd: string, force = false): Promise<WorkspaceAnalysisSnapshot> {
  return invoke<WorkspaceAnalysisSnapshot>("workspace:analyze", { cwd, ...(force ? { force: true } : {}) });
}

export async function piGetWorkspaceAnalysisStatus(cwd: string): Promise<WorkspaceAnalysisSnapshot> {
  return invoke<WorkspaceAnalysisSnapshot>("workspace:analysis-status", { cwd });
}

export async function piOnWorkspaceAnalysis(
  handler: (snapshot: WorkspaceAnalysisSnapshot) => void,
): Promise<UnlistenFn> {
  return listen<WorkspaceAnalysisSnapshot>("app://workspace-analysis", (e) => handler(e.payload));
}

export async function piSetModel(sessionId: string, modelId: string, options?: { traceId?: string }): Promise<void> {
  const traceId = options?.traceId ?? currentTurnTrace.traceId ?? generateTrace();
  const log = withTrace(appLogger, traceId);
  log.info("pi.set-model.requested", { msg: "pi.set-model.requested", sessionId, modelId });
  try {
    await getAgentClient().setModel(modelId, sessionId, { traceId });
    log.info("pi.set-model.dispatched", { msg: "pi.set-model.dispatched", sessionId, modelId });
  } catch (err) {
    log.error("pi.set-model.failed", { msg: "pi.set-model.failed", sessionId, modelId, err: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export async function piSend(
  sessionId: string,
  text: string,
  options?: { traceId?: string; autoMode?: boolean },
): Promise<void> {
  const traceId = options?.traceId ?? generateTrace();
  const log = withTrace(appLogger, traceId);
  log.info("pi.send.requested", { msg: "pi.send.requested", sessionId, textLength: text?.length ?? 0 });
  try {
    await getAgentClient().prompt(text, sessionId, {
      traceId,
      ...(options?.autoMode ? { autoMode: true } : {}),
    });
    log.info("pi.send.dispatched", { msg: "pi.send.dispatched", sessionId });
  } catch (err) {
    log.error("pi.send.failed", { msg: "pi.send.failed", sessionId, err: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export async function piSteer(sessionId: string, text: string, options?: { traceId?: string }): Promise<void> {
  const traceId = options?.traceId ?? generateTrace();
  const log = withTrace(appLogger, traceId);
  log.info("pi.steer.requested", { msg: "pi.steer.requested", sessionId, textLength: text?.length ?? 0 });
  try {
    await getAgentClient().steer(text, sessionId, { traceId });
    log.info("pi.steer.dispatched", { msg: "pi.steer.dispatched", sessionId });
  } catch (err) {
    log.error("pi.steer.failed", { msg: "pi.steer.failed", sessionId, err: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export async function piFollowUp(sessionId: string, text: string, options?: { traceId?: string }): Promise<void> {
  const traceId = options?.traceId ?? generateTrace();
  const log = withTrace(appLogger, traceId);
  log.info("pi.follow-up.requested", { msg: "pi.follow-up.requested", sessionId, textLength: text?.length ?? 0 });
  try {
    await getAgentClient().followUp(text, sessionId, { traceId });
    log.info("pi.follow-up.dispatched", { msg: "pi.follow-up.dispatched", sessionId });
  } catch (err) {
    log.error("pi.follow-up.failed", { msg: "pi.follow-up.failed", sessionId, err: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export async function piCancel(sessionId: string, options?: { traceId?: string }): Promise<void> {
  const traceId = options?.traceId ?? currentTurnTrace.traceId ?? generateTrace();
  const log = withTrace(appLogger, traceId);
  log.info("pi.cancel.requested", { msg: "pi.cancel.requested", sessionId });
  try {
    await getAgentClient().abort(sessionId, { traceId });
    log.info("pi.cancel.dispatched", { msg: "pi.cancel.dispatched", sessionId });
  } catch (err) {
    log.error("pi.cancel.failed", { msg: "pi.cancel.failed", sessionId, err: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export interface AppWorkspaceHit {
  kind: "file" | "symbol" | "folder";
  path: string;
  absPath: string;
  preview: string;
  score: number;
}

export async function workspaceSearch(
    query: string,
    cwd: string,
    options?: { limit?: number; kinds?: Array<"file" | "folder" | "symbol">; traceId?: string },
): Promise<{ hits: AppWorkspaceHit[]; duration_ms: number; source: "rg" | "grep" | "walk" | "none" }> {
    const traceId = options?.traceId ?? generateTrace();
    const log = withTrace(appLogger, traceId);
    log.info("workspace-search.requested", { msg: "workspace-search.requested", query, cwd });
    try {
        const result = await invoke<{ hits: AppWorkspaceHit[]; duration_ms: number; source: "rg" | "grep" | "walk" | "none" }>(
            "agent:workspace-search",
            { query, cwd, ...(options?.limit !== undefined ? { limit: options.limit } : {}), ...(options?.kinds ? { kinds: options.kinds } : {}), traceId },
        );
        log.info("workspace-search.dispatched", { msg: "workspace-search.dispatched", hits: result.hits.length, duration_ms: result.duration_ms });
        return result;
    } catch (err) {
        log.error("workspace-search.failed", { msg: "workspace-search.failed", err: err instanceof Error ? err.message : String(err) });
        throw err;
    }
}

export type AppThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
export type AppPermissionMode = "agent" | "plan" | "debug" | "ask";

export async function piSendContent(
    sessionId: string,
    content: Array<
        | { type: "text"; text: string }
        | { type: "image"; mediaType: string; data: string; name?: string }
        | { type: "file"; mediaType: string; data: string; name?: string }
    >,
    options?: { traceId?: string; mode?: "queue" | "steer"; autoMode?: boolean },
): Promise<{ ok: true; itemId?: string }> {
    const traceId = options?.traceId ?? generateTrace();
    const log = withTrace(appLogger, traceId);
    log.info("pi.send-content.requested", { msg: "pi.send-content.requested", sessionId, parts: content.length });
    try {
        const result = await invoke<{ ok: true; itemId?: string }>("agent:prompt-content", {
            sessionId,
            content,
            mode: options?.mode ?? "queue",
            traceId,
            ...(options?.autoMode ? { autoMode: true } : {}),
        });
        log.info("pi.send-content.dispatched", { msg: "pi.send-content.dispatched", sessionId });
        return result;
    } catch (err) {
        log.error("pi.send-content.failed", { msg: "pi.send-content.failed", sessionId, err: err instanceof Error ? err.message : String(err) });
        throw err;
    }
}

export async function piSetThinkingLevel(
    sessionId: string,
    level: AppThinkingLevel,
    options?: { traceId?: string },
): Promise<{ ok: true; level: AppThinkingLevel }> {
    const traceId = options?.traceId ?? generateTrace();
    const log = withTrace(appLogger, traceId);
    log.info("pi.set-thinking-level.requested", { msg: "pi.set-thinking-level.requested", sessionId, level });
    try {
        const result = await invoke<{ ok: true; level: AppThinkingLevel }>("agent:set-thinking-level", { sessionId, level, traceId });
        log.info("pi.set-thinking-level.dispatched", { msg: "pi.set-thinking-level.dispatched", sessionId, level });
        return result;
    } catch (err) {
        log.error("pi.set-thinking-level.failed", { msg: "pi.set-thinking-level.failed", sessionId, err: err instanceof Error ? err.message : String(err) });
        throw err;
    }
}

export async function onThinkingLevelUpdate(
    handler: (payload: { sessionId?: string; level?: AppThinkingLevel }) => void,
): Promise<UnlistenFn> {
    return listen<{ sessionId?: string; level?: AppThinkingLevel }>("pi://thinking-level-update", (e) => {
        if (e.payload && typeof e.payload === "object") {
            handler(e.payload);
        }
    });
}

export async function piSetPermissionMode(
    sessionId: string,
    mode: AppPermissionMode,
    options?: { traceId?: string },
): Promise<{ ok: true; mode: AppPermissionMode }> {
    const traceId = options?.traceId ?? generateTrace();
    const log = withTrace(appLogger, traceId);
    log.info("pi.set-permission-mode.requested", { msg: "pi.set-permission-mode.requested", sessionId, mode });
    try {
        const result = await invoke<{ ok: true; mode: AppPermissionMode }>("agent:set-permission-mode", { sessionId, mode, traceId });
        log.info("pi.set-permission-mode.dispatched", { msg: "pi.set-permission-mode.dispatched", sessionId, mode });
        return result;
    } catch (err) {
        log.error("pi.set-permission-mode.failed", { msg: "pi.set-permission-mode.failed", sessionId, err: err instanceof Error ? err.message : String(err) });
        throw err;
    }
}

export async function piApprovePlan(
    sessionId: string,
    planId?: string,
    options?: { traceId?: string },
): Promise<{ ok: true }> {
    const traceId = options?.traceId ?? generateTrace();
    return invoke<{ ok: true }>("agent:approve-plan", { sessionId, planId, traceId });
}

export async function piRevisePlan(
    sessionId: string,
    feedback: string,
    planId?: string,
    options?: { traceId?: string },
): Promise<{ ok: true }> {
    const traceId = options?.traceId ?? generateTrace();
    return invoke<{ ok: true }>("agent:revise-plan", { sessionId, planId, feedback, traceId });
}

export async function piRejectPlan(
    sessionId: string,
    planId?: string,
    options?: { traceId?: string },
): Promise<{ ok: true }> {
    const traceId = options?.traceId ?? generateTrace();
    return invoke<{ ok: true }>("agent:reject-plan", { sessionId, planId, traceId });
}

export async function piShutdown(): Promise<void> {
  await getAgentClient().dispose();
}

export const agentInit = piInit;
export const agentNewSession = piNewSession;
export const agentSetModel = piSetModel;
export const agentPrompt = piSend;
export const agentAbort = piCancel;
export const agentDispose = piShutdown;

export type AppPluginState = "pending" | "loaded" | "disabled" | "failed" | "unloaded";

export interface AppPluginStatus {
  id: string;
  name: string;
  state: AppPluginState;
  error?: string;
  kind?: "cordis" | "pi";
  source?: string;
  builtIn?: boolean;
  managed?: boolean;
  sourceScope?: "user" | "project" | "temporary";
  sourceOrigin?: "package" | "top-level";
  sourceBaseDir?: string;
  mode?: "native" | "adapter";
  adapter?: string;
   
  commands?: readonly string[];
  health?: "healthy" | "degraded" | "failed";
  packageName?: string;
  version?: string;
  diagnostics?: readonly string[];
  disabledReason?: "user" | "policy" | "load-failed";
  toolCount?: number;
  hookCount?: number;
  loadedAt?: string;
}

export interface AppProviderInventoryEntry {
  id: string;
  source: "pi-extension" | "user-config" | "builtin";
  extensionPath?: string;
}

export interface AppPluginInventory {
  entries: AppPluginStatus[];
  piExtensions: AppPluginStatus[];
  renderers: AppRendererPluginEntry[];
  packages: AppProfilePackage[];
  providers: AppProviderInventoryEntry[];
  terminals?: {
    backends: string[];
    sessionCount: number;
  };
}

export interface AppResourceInventory {
  extensions: Array<{
    id: string;
    name: string;
    path: string;
    resolvedPath?: string;
    state: AppPluginState;
    source?: string;
    builtIn?: boolean;
    managed?: boolean;
    sourceScope?: "user" | "project" | "temporary";
    sourceOrigin?: "package" | "top-level";
    sourceBaseDir?: string;
    packageName?: string;
    version?: string;
    diagnostics?: readonly string[];
    disabledReason?: "user" | "policy" | "load-failed";
    mode?: "native" | "adapter";
    adapter?: string;
    commands: string[];
    tools: string[];
    commandCount: number;
    toolCount: number;
    health: "healthy" | "degraded" | "failed";
    error?: string;
  }>;
  agents: Array<{ name: string; path: string }>;
  skills: Array<{ name: string; path: string }>;
  prompts: Array<{ name: string; path: string }>;
  themes: Array<{ name: string; path: string }>;
  hooks: Array<{ packageName: string; packageRoot: string; dialect: string; points: string[]; diagnostics: Array<{ level: string; message: string; event?: string; matcher?: string }> }>;
  diagnostics: Array<{ type: string; path?: string; message: string }>;
}

export interface AppPluginEvent {
  type: string;
  payload: unknown;
  eventVersion?: 1;
  sequence?: number;
  timestamp?: string;
  sessionId?: string;
}

export interface AppSessionEventRecord extends AppPluginEvent {
  sequence: number;
  sessionSequence?: number;
  timestamp: string;
}

export interface AppRendererPluginEntry {
  id: string;
  moduleId?: string;
  moduleKey?: string;
  name: string;
  inject?: string[];
  external?: string[];
  immediately?: boolean;
  config?: unknown;
  disabled?: boolean;
  moduleUrl?: string;
}

export interface AppRendererPluginBootGraph {
  rev: string;
  entries: Array<{
    id: string;
    url: string;
    rev: string;
    inject?: string[];
    external?: string[];
    immediately?: boolean;
  }>;
}

export interface AppRemoteContribution {
  package: string;
  descriptors: Array<{
    namespace: string;
    method: string;
    [key: string]: unknown;
  }>;
}

export async function agentListPlugins(): Promise<AppPluginStatus[]> {
  return getAgentClient().listPlugins() as Promise<AppPluginStatus[]>;
}

export async function agentPluginInventory(): Promise<AppPluginInventory> {
  return getAgentClient().pluginInventory() as Promise<AppPluginInventory>;
}

export async function agentPluginSnapshot(): Promise<PluginSnapshot> {
  return getAgentClient().pluginSnapshot() as Promise<PluginSnapshot>;
}

export async function agentPluginReadiness(): Promise<PluginReadinessSnapshot> {
  return getAgentClient().pluginReadiness() as Promise<PluginReadinessSnapshot>;
}

export interface AgentToolDescriptor {
  name: string;
  label: string;
  description: string;
   
  source: "pi" | "app";
   
  piPackageHint: string | null;
}

export async function agentToolsList(): Promise<AgentToolDescriptor[]> {
  return getAgentClient().toolsList() as Promise<AgentToolDescriptor[]>;
}

export async function agentDeepSeekCordisSnapshot(): Promise<unknown> {
  return getAgentClient().deepSeekCordisSnapshot();
}

export interface HarnessRecoveryIntent {
  rpcId: string;
  method: string;
  status: "pending" | "uncertain";
  createdAt: number;
  expiresAt: number;
  claimedBy?: string;
  claimExpiresAt?: number;
}

export interface HarnessRecoveryClaim {
  rpcId: string;
  method: string;
  status: "claimed";
  claimant: string;
  expiresAt: number;
  token: string;
}

export interface HarnessRecoveryResolve {
	rpcId: string;
	status: "committed" | "aborted";
	claimant?: string;
	receipt: { recovered: true; rpcId: string; status: "committed" | "aborted"; claimant?: string };
}

export async function harnessRecoveryStatus(): Promise<PluginSnapshotRecovery> {
  return invoke<PluginSnapshotRecovery>("harness:recovery-status");
}

export async function harnessRecoveryList(): Promise<{ intents: readonly HarnessRecoveryIntent[] }> {
  return invoke<{ intents: readonly HarnessRecoveryIntent[] }>("harness:recovery-list");
}

export async function harnessRecoveryClaim(rpcId: string, claimant: string): Promise<HarnessRecoveryClaim> {
  return invoke<HarnessRecoveryClaim>("harness:recovery-claim", { rpcId, claimant });
}

export async function harnessRecoveryResolve(rpcId: string, token: string, action: "committed" | "aborted"): Promise<HarnessRecoveryResolve> {
  return invoke<HarnessRecoveryResolve>("harness:recovery-resolve", { rpcId, token, action });
}

export type DeepSeekPiBridgeDescription = {
  protocol: "app.pi.v1";
  runtime: "pi";
  capabilities: Record<string, readonly string[]>;
};

export async function agentDeepSeekPiBridgeDescription(): Promise<DeepSeekPiBridgeDescription> {
  return getAgentClient().deepSeekPiDescribe() as Promise<DeepSeekPiBridgeDescription>;
}

export async function agentDeepSeekPiCapability<T = unknown>(
  capability: "session" | "web" | "subagent",
  method: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const bridge = await agentDeepSeekPiBridgeDescription();
  if (!bridge.capabilities[capability]?.includes(method)) {
    throw new Error(`DeepSeek Pi capability is unavailable: ${capability}/${method}`);
  }
  return agentDeepSeekCordisInvoke({
    service: "pi",
    method: "invokeCapability",
    args: { capability, method, args },
  }) as Promise<T>;
}

export async function agentDeepSeekCordisInvoke(request: { service: string; method: string; args?: readonly unknown[] | Record<string, unknown>; parameters?: readonly string[] }): Promise<unknown> {
  return getAgentClient().deepSeekCordisInvoke(request);
}

export async function agentResourceInventory(): Promise<AppResourceInventory> {
  return invoke<AppResourceInventory>("agent:resource-inventory");
}

export async function agentListRendererPluginEntries(): Promise<AppRendererPluginEntry[]> {
  return getAgentClient().rendererPluginEntries() as Promise<AppRendererPluginEntry[]>;
}

export async function agentRendererPluginBootGraph(): Promise<AppRendererPluginBootGraph> {
  return invoke<AppRendererPluginBootGraph>("agent:renderer-plugin-boot");
}

export async function agentResolveRendererPluginModule(moduleKey: string): Promise<string> {
  return invoke<string>("agent:renderer-plugin-module", { moduleKey });
}

export async function agentListRemoteContributions(): Promise<AppRemoteContribution[]> {
  return invoke<AppRemoteContribution[]>("agent:remote-contributions");
}

export interface AppTypertCatalog {
  packages: Array<{
    package: string;
    face: "host";
    key: string;
    model: Record<string, unknown>;
    invocations: unknown[];
    schemas: Array<{ key: string; name: string; schema?: Record<string, unknown> }>;
  }>;
  diagnostics: Array<{ package: string; key: string; message: string }>;
}

export async function agentTypertCatalog(): Promise<AppTypertCatalog> {
  return invoke<AppTypertCatalog>("dsh:rpc", {
    type: "client-request",
    rpcId: `typert-catalog-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    method: "typert.catalog",
    payload: {},
  }).then((response) => {
    const result = response as { result?: { ok?: boolean; value?: AppTypertCatalog; error?: { message?: string } } };
    if (!result.result?.ok) throw new Error(result.result?.error?.message ?? "Typert catalog is unavailable");
    return result.result.value as AppTypertCatalog;
  });
}

export async function agentPluginEvents(): Promise<AppPluginEvent[]> {
  return getAgentClient().pluginEvents() as Promise<AppPluginEvent[]>;
}

export interface PiSessionEntry {
  type: string;
  id: string;
  parentId: string | null;
  timestamp: string;
   
  message?: {
    role: "user" | "assistant" | "tool";
    content: Array<
      | { type: "text"; text: string }
      | { type: "thinking"; text: string }
      | { type: "toolCall"; id: string; name: string; arguments: unknown; result?: unknown }
      | { type: string; [key: string]: unknown }
    >;
    timestamp?: number;
  };
   
  provider?: string;
  modelId?: string;
   
  thinkingLevel?: string;
   
  customType?: string;
  data?: unknown;
}

export async function agentSessionMessages(sessionId: string): Promise<PiSessionEntry[]> { return invoke<PiSessionEntry[]>("agent:session-messages", { sessionId }); }

export async function restoreDocument(sessionId: string, sourceDocumentId?: string): Promise<{ ok: true; content: string } | { ok: false; code: "unsupported" | "missing" | "disposed"; message: string }> {
  return invoke("agent:document-restore", { sessionId, ...(sourceDocumentId === undefined ? {} : { sourceDocumentId }) });
}

export interface SessionEntriesProjection {
  messages: Array<{
    id: string;
    role: "user" | "assistant";

    createdAt?: number;
    completedAt?: number;
    parts: Array<
      | { kind: "text"; text: string }
      | { kind: "thought"; text: string }
      | { kind: "file"; name: string; mediaType: string; data: string }
      | {
          kind: "tool_call";
          toolCall: {
            toolCallId: string;
            title: string;
            kind: string;
            status: "completed" | "failed";
            rawInput?: unknown;
            content: unknown[];
            startedAt?: number;
            completedAt?: number;
            durationMs?: number;
          };
        }
    >;
    complete: boolean;

    error?: { message: string; code?: string };
  }>;
  model?: { provider: string; modelId: string };
}

export function inferErrorCode(raw: string): string | undefined {
  const text = raw.toLowerCase();
  if (/402|insufficient[_ ]?credit|insufficient[_ ]?quota|payment required|insufficient[_ ]?balance/.test(text)) {
    return "billing_error";
  }
  if (/429|rate[_ ]?limit|too many requests|quota|\u7528\u91cf\u4e0a\u9650/.test(text)) return "rate_limit_error";
  if (/401|unauthorized|invalid[_ ]api[_ ]key|api key/.test(text)) return "auth_error";
  if (/403|forbidden|permission/.test(text)) return "permission_error";
  if (/404|not found|unknown model|model.*not.*exist/.test(text)) return "model_not_found";
  if (/5\d\d|server error|overloaded|unavailable/.test(text)) return "provider_error";
  if (
    /timeout|timed ?out|socket hang up|econnreset|eai_again|etimedout|terminated|fetch failed|network.?error|connection.?(?:closed|reset|lost)|other side closed|stream disconnected|socket connection was closed/.test(
      text,
    )
  ) {
    return "network_error";
  }
  if (/abort|cancel/.test(text)) return "aborted";

  return undefined;
}

function extractDiffPartsFromToolResult(
  contentArr: Array<{ type?: unknown; diff?: unknown }>,
  details: unknown,
  fallbackArgs?: unknown,
  toolName?: string,
): Array<{ type: "diff"; diff: Record<string, unknown> }> {
  const diffs: Array<{ type: "diff"; diff: Record<string, unknown> }> = [];
  for (const item of contentArr) {
    if (item && item.type === "diff" && item.diff && typeof item.diff === "object") {
      diffs.push({ type: "diff", diff: item.diff as Record<string, unknown> });
    }
  }
  if (diffs.length > 0) return diffs;

  const argsObj = fallbackArgs && typeof fallbackArgs === "object" ? (fallbackArgs as Record<string, unknown>) : {};
  const argsPath =
    typeof argsObj.path === "string"
      ? argsObj.path
      : typeof argsObj.file_path === "string"
        ? argsObj.file_path
        : typeof argsObj.file === "string"
          ? argsObj.file
          : "";

  if (details && typeof details === "object") {
    const det = details as Record<string, unknown>;
    if (Array.isArray(det.diffs)) {
      for (const raw of det.diffs as unknown[]) {
        if (!raw || typeof raw !== "object") continue;
        const r = raw as Record<string, unknown>;
        if (typeof r.path !== "string" || !r.path) continue;
        diffs.push({
          type: "diff",
          diff: {
            path: r.path,
            old: typeof r.old === "string" ? r.old : "",
            new: typeof r.new === "string" ? r.new : "",
            ...(typeof r.isNew === "boolean" ? { isNew: r.isNew } : {}),
          },
        });
      }
      if (diffs.length > 0) return diffs;
    }
    if (typeof det.patch === "string" && det.patch.trim()) {
      const pathVal = typeof det.file === "string" ? det.file : argsPath;
      if (pathVal) {
        diffs.push({
          type: "diff",
          diff: {
            path: pathVal,
            old: "",
            new: "",
            patch: det.patch,
            ...(typeof det.firstChangedLine === "number" ? { firstChangedLine: det.firstChangedLine } : {}),
          },
        });
        return diffs;
      }
    }
  }

  const key = (toolName ?? "").trim().toLowerCase();
  if (key === "write" || key === "write_file" || key === "create_file") {
    if (argsPath && typeof argsObj.content === "string") {
      diffs.push({
        type: "diff",
        diff: { path: argsPath, old: "", new: argsObj.content, isNew: true },
      });
    }
  } else if (key === "apply_patch" && argsPath && typeof argsObj.patch === "string" && argsObj.patch.trim()) {
    diffs.push({
      type: "diff",
      diff: { path: argsPath, old: "", new: "", patch: argsObj.patch },
    });
  }
  return diffs;
}

function isSyntheticBrainFollowUp(parts: SessionEntriesProjection["messages"][number]["parts"]): boolean {
  if (parts.length !== 1 || parts[0]?.kind !== "text") return false;
  const trimmed = parts[0].text.trimStart();
  return (
    trimmed.startsWith("[TripWire Corrective Retry]:") ||
    trimmed.startsWith("Self-critic check flagged missing verification") ||
    trimmed.startsWith("<goalJudgeFeedback ") ||
    trimmed.startsWith("Continue objective.")
  );
}

export function sessionEntriesToChatMessages(entries: readonly PiSessionEntry[]): SessionEntriesProjection {
  const messages: SessionEntriesProjection["messages"] = [];
  const toolResultByCallId = new Map<
    string,
    {
      isError: boolean;
      content: Array<{ type: string; text?: string; diff?: Record<string, unknown> }>;
      details?: unknown;
      commandOutput?: { command?: string; output: string };
    }
  >();

  for (const entry of entries) {
    if (entry.type !== "message" || !entry.message) continue;
    const msgObj = entry.message as unknown as {
      role?: unknown;
      toolCallId?: unknown;
      isError?: unknown;
      content?: unknown;
      details?: unknown;
    };
    if (msgObj.role === "toolResult" || msgObj.role === "tool") {
      const callId = typeof msgObj.toolCallId === "string" ? msgObj.toolCallId : "";
      if (!callId) continue;
      const contentArr = Array.isArray(msgObj.content)
        ? (msgObj.content as Array<{ type?: unknown; text?: unknown; command?: unknown; output?: unknown; diff?: unknown }>)
        : typeof msgObj.content === "string"
          ? [{ type: "text", text: msgObj.content }]
          : [];
      const textParts: Array<{ type: string; text?: string; diff?: Record<string, unknown> }> = [];
      let commandOutput: { command?: string; output: string } | undefined;
      for (const item of contentArr) {
        if (!item || typeof item !== "object") continue;
        if (item.type === "command_output" && typeof item.output === "string") {
          commandOutput = {
            ...(typeof item.command === "string" ? { command: item.command } : {}),
            output: item.output,
          };
        } else if (item.type === "diff" && item.diff && typeof item.diff === "object") {
          textParts.push({ type: "diff", diff: item.diff as Record<string, unknown> });
        } else if (typeof item.text === "string") {
          textParts.push({ type: "text", text: item.text });
        }
      }
      toolResultByCallId.set(callId, {
        isError: Boolean(msgObj.isError),
        content: textParts,
        details: msgObj.details,
        ...(commandOutput ? { commandOutput } : {}),
      });
    }
  }

  let model: SessionEntriesProjection["model"];
  for (const entry of entries) {
    if (entry.type === "message" && entry.message) {
      const role = entry.message.role;
      if (role !== "user" && role !== "assistant") continue;
      const parts: SessionEntriesProjection["messages"][number]["parts"] = [];
      for (const part of entry.message.content ?? []) {
        if (part.type === "text" && typeof (part as { text?: string }).text === "string") {
          parts.push({ kind: "text", text: (part as { text: string }).text });
        } else if (part.type === "thinking" && typeof (part as { text?: string }).text === "string") {
          parts.push({ kind: "thought", text: (part as { text: string }).text });
        } else if ((part.type === "file" || part.type === "image") && typeof (part as { data?: string }).data === "string") {
          const attachment = part as unknown as { name?: unknown; mediaType?: unknown; data: string };
          parts.push({
            kind: "file",
            name: typeof attachment.name === "string" && attachment.name ? attachment.name : part.type === "image" ? "image" : "attachment",
            mediaType: typeof attachment.mediaType === "string" && attachment.mediaType
              ? attachment.mediaType
              : "application/octet-stream",
            data: attachment.data,
          });
        } else if (part.type === "toolCall") {
          const tc = part as { id?: string; name?: string; arguments?: unknown; result?: unknown; isError?: unknown };
          const toolCallId = tc.id ?? `tc-${entry.id}-${parts.length}`;
          const linkedResult = toolResultByCallId.get(toolCallId);
          let content: unknown[] = linkedResult
            ? linkedResult.commandOutput
              ? [{ type: "command_output", ...linkedResult.commandOutput }]
              : linkedResult.content
            : Array.isArray(tc.result)
              ? (tc.result as unknown[])
              : tc.result !== undefined
                ? [{ type: "text", text: typeof tc.result === "string" ? tc.result : JSON.stringify(tc.result) }]
                : [];
          if (linkedResult && !linkedResult.isError && !content.some((c) => Boolean(c && typeof c === "object" && (c as { type?: string }).type === "diff"))) {
            const reconstructed = extractDiffPartsFromToolResult([], linkedResult.details, tc.arguments, tc.name);
            if (reconstructed.length > 0) {
              content = [...reconstructed, ...content];
            }
          }
          const failed = linkedResult ? linkedResult.isError : Boolean(tc.isError);
          const resultDetails =
            linkedResult?.details && typeof linkedResult.details === "object"
              ? (linkedResult.details as { startedAt?: unknown; completedAt?: unknown; durationMs?: unknown })
              : undefined;
          const startedAt = typeof resultDetails?.startedAt === "number" ? resultDetails.startedAt : undefined;
          const completedAt = typeof resultDetails?.completedAt === "number" ? resultDetails.completedAt : undefined;
          const durationMs =
            typeof resultDetails?.durationMs === "number" && Number.isFinite(resultDetails.durationMs)
              ? Math.max(0, resultDetails.durationMs)
              : startedAt !== undefined && completedAt !== undefined
                ? Math.max(0, completedAt - startedAt)
                : undefined;
          parts.push({
            kind: "tool_call",
            toolCall: {
              toolCallId,
              title: tc.name ?? "tool",
              kind: tc.name ?? "tool",
              status: failed ? "failed" : "completed",
              ...(tc.arguments !== undefined ? { rawInput: tc.arguments } : {}),
              ...(startedAt !== undefined ? { startedAt } : {}),
              ...(completedAt !== undefined ? { completedAt } : {}),
              ...(durationMs !== undefined ? { durationMs } : {}),
              content,
            },
          });
        }
      }

      const rawMsg = entry.message as unknown as {
        errorMessage?: unknown;
        stopReason?: unknown;

        timestamp?: number;
      };
      const errorMessage =
        typeof rawMsg.errorMessage === "string" && rawMsg.errorMessage.trim()
          ? rawMsg.errorMessage.trim()
          : undefined;
      const failed = errorMessage !== undefined || rawMsg.stopReason === "error";
      const messageError = failed
        ? {
            message: errorMessage ?? "This response could not be completed (model or connection error).",
            code: errorMessage ? inferErrorCode(errorMessage) : undefined,
          }
        : undefined;
      if (parts.length === 0 && !messageError) continue;
      if (role === "user" && isSyntheticBrainFollowUp(parts)) continue;

      const createdAt =
        typeof rawMsg.timestamp === "number"
          ? rawMsg.timestamp
          : Date.parse(entry.timestamp) || Date.now();
      const prev = messages[messages.length - 1];
      if (role === "assistant" && prev && prev.role === "assistant" && !prev.error && !messageError) {
        prev.parts.push(...parts);
        prev.completedAt = createdAt;
        continue;
      }
      messages.push({
        id: entry.id,
        role,
        parts,
        complete: true,
        createdAt,
        ...(role === "assistant" ? { completedAt: createdAt } : {}),
        ...(messageError ? { error: messageError } : {}),
      });
    } else if (entry.type === "model_change" && entry.provider && entry.modelId) {
      model = { provider: entry.provider, modelId: entry.modelId };
    }
  }
  return { messages, model };
}

export async function agentSessionEventLog(query?: { sessionId?: string; sinceSequence?: number; limit?: number }): Promise<AppSessionEventRecord[]> {
  return getAgentClient().eventLog(query) as Promise<AppSessionEventRecord[]>;
}

export interface AgentEventLogReplayResult {
  sessionId: string;
  fromSequence: number;
  count: number;
  entries: AppSessionEventRecord[];
  cursor?: {
    earliestSequence: number;
    latestSequence: number;
    generation: number;
    available: number;
  };
}

export async function attachEventLogSurface(sessionId: string, surfaceId: string): Promise<unknown> { return invoke("agent:event-log-surface-attach", { sessionId, surfaceId }); }
export async function detachEventLogSurface(sessionId: string, surfaceId: string): Promise<unknown> { return invoke("agent:event-log-surface-detach", { sessionId, surfaceId }); }
export interface SurfaceEventLogReplayResult { ok: true; events: unknown[]; nextCursor: string | null; truncated: boolean; }
export interface SurfaceEventLogReplayError { ok: false; code: string; message: string; }
export type SurfaceEventLogReplayResponse = SurfaceEventLogReplayResult | SurfaceEventLogReplayError;
export async function eventLogReplay(sessionId: string, surfaceId: string, sinceEventId?: string, limit = 2000): Promise<SurfaceEventLogReplayResponse> {
  return invoke<SurfaceEventLogReplayResponse>("agent:event-log-replay", { sessionId, surfaceId, ...(sinceEventId === undefined ? {} : { sinceEventId }), limit });
}

export async function agentEventLogReplay(
  sessionId: string,
  fromSequence: number,
  limit = 2000,
): Promise<AgentEventLogReplayResult> {
  return invoke<AgentEventLogReplayResult>("agent:event-log-replay", { sessionId, fromSequence, limit });
}

export async function agentCurrentModel(): Promise<unknown> {
  return getAgentClient().currentModel();
}

export async function agentListCommands(): Promise<unknown[]> {
  return invoke<unknown[]>("agent:commands-list");
}

export async function agentOnPluginEvent(
  handler: (event: AppPluginEvent) => void,
): Promise<UnlistenFn> {
  return getAgentClient().onPluginEvent((event) => handler(event as AppPluginEvent));
}

export async function agentOnEvent(
  handler: (event: AppPluginEvent) => void,
): Promise<UnlistenFn> {
  return getAgentClient().onAgentEvent((event) => handler(event as AppPluginEvent));
}

export async function agentOnPiTelemetryEvent(
  handler: (event: { name: string; level: "debug" | "info" | "warn" | "error"; props?: Record<string, unknown>; ts?: number }) => void,
): Promise<UnlistenFn> {
  return getAgentClient().onPiTelemetryEvent((event) =>
    handler(event as { name: string; level: "debug" | "info" | "warn" | "error"; props?: Record<string, unknown>; ts?: number }),
  );
}

export async function agentSetPluginEnabled(
  id: string,
  enabled: boolean,
): Promise<AppPluginStatus | null> {
  return getAgentClient().setPluginEnabled(id, enabled) as Promise<AppPluginStatus | null>;
}

export async function agentReloadPlugin(id: string): Promise<AppPluginStatus | null> {
  return getAgentClient().reloadPlugin(id) as Promise<AppPluginStatus | null>;
}

export async function agentUpdatePluginConfig(
  id: string,
  config: unknown,
): Promise<AppPluginStatus | null> {
  return getAgentClient().updatePluginConfig(id, config) as Promise<AppPluginStatus | null>;
}

export interface AppPluginTransactionReceiptResult {
  ok: boolean;
  transactionId?: string;
  surface?: string;
  error?: string;
}

export interface AppPluginActiveTransaction {
  transactionId: string;
  kind: string;
  target: string;
  requiredReceipts: readonly string[];
}

export async function agentReportTransactionReceipt(
  transactionId: string,
  surface: string,
  details?: Record<string, unknown>,
): Promise<AppPluginTransactionReceiptResult> {
  return invoke<AppPluginTransactionReceiptResult>("agent:transaction-receipt", {
    transactionId,
    surface,
    ...(details ? { details } : {}),
  });
}

export async function agentListActiveTransactions(): Promise<AppPluginActiveTransaction[]> {
  return invoke<AppPluginActiveTransaction[]>("agent:transaction-list");
}

export interface AppPluginStateSnapshot {
  updatedAt: string;
  overrides: Record<string, { disabled?: boolean; config?: unknown }>;
  piExtensions?: Record<string, { enabled?: boolean; config?: unknown }>;
}

export interface AppProfilePackage {
  name: string;
  version?: string;
  path: string;
  installed: boolean;
  bundle: boolean;
  client: boolean;
  pi: boolean;
  remote: boolean;
  typert: boolean;
  cordis: boolean;
  listed: boolean;
  health: "healthy" | "degraded";
  dependencies: AppProfileDependencyDiagnostic[];
  manifest: {
    schema: "app.plugin.v1";
    name: string;
    path: string;
    version?: string;
    namespaces: Array<"app" | "dsh" | "pi">;
    surfaces: Array<{ kind: "bundle" | "pi" | "renderer" | "remote" | "typert" | "cordis"; namespace: "app" | "dsh" | "pi"; resources?: string[] }>;
    listed: boolean;
    health: "healthy" | "degraded";
    loaded: Array<"bundle" | "pi" | "renderer" | "remote" | "typert" | "cordis">;
    missing: Array<"bundle" | "pi" | "renderer" | "remote" | "typert" | "cordis">;
  };
}

export interface AppProfileDependencyDiagnostic {
  name: string;
  requested: string;
  installed?: string;
  kind: "dependency" | "optional" | "peer";
  health: "ok" | "missing" | "version-mismatch" | "invalid";
  message: string;
}

export async function agentProfilePackages(): Promise<AppProfilePackage[]> {
  return getAgentClient().profilePackages() as Promise<AppProfilePackage[]>;
}

export async function agentInstallProfilePackage(source: string): Promise<AppProfilePackage> {
  return getAgentClient().installProfilePackage(source) as Promise<AppProfilePackage>;
}

export async function agentRemoveProfilePackage(name: string): Promise<void> {
  await getAgentClient().removeProfilePackage(name);
}

export async function agentHashContent(content: string): Promise<{ hash: string | null; error?: string }> {
  return invoke<{ hash: string | null; error?: string }>("plugin:hash-content", { content });
}

export interface AppDefaultPiPackageResult {
  spec: string;
  status: "installed" | "skipped" | "failed";
  error?: string;
}
export async function agentInstallDefaultPiPackages(
  options: { force?: boolean } = {},
): Promise<AppDefaultPiPackageResult[]> {
  return getAgentClient().installDefaultPiPackages(options) as Promise<AppDefaultPiPackageResult[]>;
}

export async function agentGetStoredPluginState(): Promise<AppPluginStateSnapshot | null> {
  return getAgentClient().getStoredPluginState() as Promise<AppPluginStateSnapshot | null>;
}

export async function agentResetPluginState(
  id: string,
): Promise<AppPluginStateSnapshot> {
  return getAgentClient().resetPluginState(id) as Promise<AppPluginStateSnapshot>;
}

export async function piRenameSession(
  sessionId: string,
  title: string,
  cwd?: string,
): Promise<void> {
  assertRealSessionId(sessionId, "piRenameSession");
  await invoke<void>("sessions:rename", { sessionId, title, cwd: cwd ?? null });
}

export interface DeleteSessionResult {
  ok: boolean;
  error?: string;
}

export async function piDeleteSession(sessionId: string, cwd?: string): Promise<DeleteSessionResult> {
  assertRealSessionId(sessionId, "piDeleteSession");
  return invoke<DeleteSessionResult>("sessions:delete", { sessionId, cwd: cwd ?? null });
}

export async function piSetSessionPinned(
  sessionId: string,
  pinned: boolean,
): Promise<boolean> {
  assertRealSessionId(sessionId, "piSetSessionPinned");
  return invoke<boolean>("sessions:set-pinned", { id: sessionId, pinned });
}

export async function piSetSessionArchived(
  sessionId: string,
  archived: boolean,
): Promise<boolean> {
  assertRealSessionId(sessionId, "piSetSessionArchived");
  return invoke<boolean>("sessions:set-archived", { id: sessionId, archived });
}

export async function piSetAllSessionsArchived(
  archived: boolean,
): Promise<{ updated: number }> {
  return invoke<{ updated: number }>("sessions:set-all-archived", { archived });
}

export async function piSessionInfo(sessionId: string): Promise<SessionInfoResponse | null> {
	return invoke<SessionInfoResponse>("agent:session-info", { sessionId });
}

export async function piSessionUsage(sessionId: string): Promise<SessionUsage | null> {
	const resp = await invoke<{ usage: SessionUsage } | null>("agent:session-usage", { sessionId });
	return resp?.usage ?? null;
}

export async function piResolvePermission(
  requestId: string,
  outcome: { optionId?: string; cancelled?: boolean }
): Promise<void> {
	const handledByRpc = resolveRendererRpcInteraction(requestId, {
		optionId: outcome.optionId,
		cancelled: outcome.cancelled ?? false,
	});
	if (handledByRpc) return;
	await invoke<void>("agent:resolve-permission", {
    requestId,
    optionId: outcome.optionId ?? null,
    cancelled: outcome.cancelled ?? false,
  });
}

export async function piResolveQuestion(
  requestId: string,
  outcome: {
     
    answers?: Record<string, string | string[]>;
     
    annotations?: Record<string, { preview?: string; notes?: string }>;
    cancelled?: boolean;
  }
): Promise<void> {
	const handledByRpc = resolveRendererRpcInteraction(requestId, {
		answers: outcome.answers ?? {},
		annotations: outcome.annotations ?? {},
		cancelled: outcome.cancelled ?? false,
	});
	if (handledByRpc) return;
	await invoke<void>("agent:resolve-question", {
    requestId,
    answers: outcome.answers ?? null,
    annotations: outcome.annotations ?? null,
    cancelled: outcome.cancelled ?? false,
  });
}

export * from "./piClientProviders";

export async function skillsList(cwd?: string): Promise<SkillInfo[]> {
  return invoke<SkillInfo[]>("skills:list", { cwd: cwd ?? null });
}

export async function skillsAdd(path: string, cwd?: string): Promise<void> {
  await invoke<void>("skills:add", { path, cwd: cwd ?? null });
}

export async function skillsRemove(path: string, cwd?: string): Promise<void> {
  await invoke<void>("skills:remove", { path, cwd: cwd ?? null });
}

export async function skillsToggle(name: string, enabled: boolean): Promise<void> {
  await invoke<void>("skills:toggle", { name, enabled });
}

export async function mcpList(sessionId?: string): Promise<McpServerEntry[]> {
  return invoke<McpServerEntry[]>("mcp:list", { sessionId: sessionId ?? null });
}

export async function mcpStatus(): Promise<McpRuntimeStatus[]> {
  return invoke<McpRuntimeStatus[]>("mcp:status");
}

export async function mcpUpsert(sessionId: string, server: McpUpsertRequest): Promise<void> {
  await invoke<void>("mcp:upsert", { sessionId, server });
}

export async function mcpDelete(sessionId: string, name: string): Promise<void> {
  await invoke<void>("mcp:delete", { sessionId, name });
}

export async function mcpToggle(sessionId: string, name: string, enabled: boolean): Promise<void> {
  await invoke<void>("mcp:toggle", { sessionId, name, enabled });
}

export async function mcpConfigPath(): Promise<string> {
  return invoke<string>("mcp:config-path");
}

export async function mcpConfigRead(): Promise<McpConfigFile> {
  return invoke<McpConfigFile>("mcp:config-read");
}

export async function mcpConfigSave(content: string, sessionId?: string): Promise<void> {
  await invoke<void>("mcp:config-save", { content, sessionId: sessionId ?? null });
}

export async function mcpAuthTrigger(
  sessionId: string,
  serverName: string,
): Promise<McpAuthTriggerResult> {
  return invoke<McpAuthTriggerResult>("mcp_auth_trigger", { sessionId, serverName });
}

export async function mcpAuthCancel(serverName: string): Promise<{ cancelled: boolean }> {
  return invoke<{ cancelled: boolean }>("mcp_auth_cancel", { serverName });
}

export async function mcpAuthStatus(sessionId: string): Promise<McpAuthStatusEntry[]> {
  return invoke<McpAuthStatusEntry[]>("mcp_auth_status", { sessionId });
}

export async function connectorsCliStatus(
  root: string,
  source: string,
): Promise<ConnectorCliStatus> {
  return invoke<ConnectorCliStatus>("connectors_cli_status", { root, source });
}

export async function connectorsCliAuth(
  root: string,
  source: string,
): Promise<ConnectorCliAuthResult> {
  return invoke<ConnectorCliAuthResult>("connectors_cli_auth", { root, source });
}

export async function connectorsCliAuthCancel(source: string): Promise<void> {
  await invoke<void>("connectors_cli_auth_cancel", { source });
}

export async function connectorsCliUnauth(root: string, source: string): Promise<void> {
  await invoke<void>("connectors_cli_unauth", { root, source });
}

export async function connectorsCliSkillsDir(
  root: string,
  source: string,
): Promise<string | null> {
  return invoke<string | null>("connectors_cli_skills_dir", { root, source });
}

export function onConnectorCliAuthUrl(
  cb: (e: ConnectorCliAuthUrlEvent) => void,
): Promise<UnlistenFn> {
  return listen<ConnectorCliAuthUrlEvent>("connector://cli-auth-url", (ev) => cb(ev.payload));
}

export function onConnectorCliAuthLog(
  cb: (e: ConnectorCliAuthLogEvent) => void,
): Promise<UnlistenFn> {
  return listen<ConnectorCliAuthLogEvent>("connector://cli-auth-log", (ev) => cb(ev.payload));
}

export function onConnectorCliAuthDone(
  cb: (e: ConnectorCliAuthDoneEvent) => void,
): Promise<UnlistenFn> {
  return listen<ConnectorCliAuthDoneEvent>("connector://cli-auth-done", (ev) => cb(ev.payload));
}

export async function connectorsDefaultRoot(): Promise<string> {
  return invoke<string>("connectors_default_root");
}

export async function connectorsListRoots(root: string): Promise<string[]> {
  return invoke<string[]>("connectors_list_roots", { root });
}

export async function connectorsLoad(root?: string): Promise<ConnectorCatalog> {
  return invoke<ConnectorCatalog>("connectors_load", { root: root ?? null });
}

export async function connectorsIcon(path: string, root?: string): Promise<string> {
  return invoke<string>("connectors_icon", { path, root: root ?? null });
}

export async function connectorsReadMcpConfig(root: string, source: string): Promise<string> {
  return invoke<string>("connectors_read_mcp_config", { root, source });
}

export async function openUrl(url: string): Promise<void> {
  await invoke<void>("open_url", { url });
}

export async function skillsCatalogDefaultRoot(): Promise<string> {
  return invoke<string>("skills_catalog_default_root");
}

export async function skillsCatalogListRoots(root: string): Promise<string[]> {
  return invoke<string[]>("skills_catalog_list_roots", { root });
}

export async function skillsCatalogLoad(
  root?: string,
  builtinRoot?: string,
): Promise<SkillCatalog> {
  return invoke<SkillCatalog>("skills_catalog_load", {
    root: root ?? null,
    builtinRoot: builtinRoot ?? null,
  });
}

export async function skillsCatalogReadSkill(dir: string, root?: string, builtinRoot?: string): Promise<string> {
  return invoke<string>("skills_catalog_read_skill", { dir, root: root ?? null, builtinRoot: builtinRoot ?? null });
}

export interface ParsedSkillFrontmatter {
  frontmatter: Record<string, unknown>;
  body: string;
}

export async function parseSkillFrontmatter(raw: string): Promise<ParsedSkillFrontmatter> {
  const bridge = getPiBridge();
  if (!bridge) return { frontmatter: {}, body: raw };
  try {
    return await bridge.text.parseFrontmatter(raw);
  } catch {
    return { frontmatter: {}, body: raw };
  }
}

export async function expertsDefaultRoot(): Promise<string> {
  return invoke<string>("experts_default_root");
}

export async function expertsListRoots(root: string): Promise<string[]> {
  return invoke<string[]>("experts_list_roots", { root });
}

export async function expertsLoad(root?: string): Promise<ExpertCatalog> {
  return invoke<ExpertCatalog>("experts_load", { root: root ?? null });
}

export async function expertsThumbnail(path: string, root?: string): Promise<string> {
  return invoke<string>("experts_thumbnail", { path, root: root ?? null });
}

export async function expertsImageBytes(path: string, root?: string): Promise<string> {
  return invoke<string>("experts_image_bytes", { path, root: root ?? null });
}

export async function expertsReadAgentPrompt(
  root: string,
  plugin: string,
  agentName: string,
): Promise<string> {
  return invoke<string>("experts_read_agent_prompt", { root, plugin, agentName });
}

export async function expertsLinkAgents(root: string, plugin: string): Promise<number> {
  return invoke<number>("experts_link_agents", { root, plugin });
}

export async function workbuddyImportPreview(sourceRoot: string, pluginId: string): Promise<WorkBuddyImportPreview> {
  return invoke<WorkBuddyImportPreview>("workbuddy_import_preview", { sourceRoot, pluginId });
}

export async function workbuddyImportConfirm(previewToken: string): Promise<WorkBuddyImportResult> {
  return invoke<WorkBuddyImportResult>("workbuddy_import_confirm", { previewToken });
}

export async function workbuddyImportStatus(importId: string): Promise<WorkBuddyImportStatus | undefined> {
  return invoke<WorkBuddyImportStatus | undefined>("workbuddy_import_status", { importId });
}

export async function workbuddyImportRollback(importId: string): Promise<WorkBuddyImportResult> {
  return invoke<WorkBuddyImportResult>("workbuddy_import_rollback", { importId });
}

export async function piSetSessionExpert(
  sessionId: string,
  expertId: string,
  expertName: string,
  source: string,
  avatarLocal?: string,
): Promise<boolean> {
  assertRealSessionId(sessionId, "piSetSessionExpert");
  return invoke<boolean>("pi_set_session_expert", { sessionId, expertId, expertName, source, avatarLocal: avatarLocal ?? null });
}

export async function piClearSessionExpert(sessionId: string): Promise<boolean> {
  return invoke<boolean>("pi_clear_session_expert", { sessionId });
}

export async function agentsList(cwd?: string): Promise<AgentEntry[]> {
  return invoke<AgentEntry[]>("agents_list", { cwd: cwd ?? null });
}

export async function agentsGet(path: string): Promise<string> {
  return invoke<string>("agents_get", { path });
}

export async function agentsSave(name: string, raw: string): Promise<AgentEntry> {
  return invoke<AgentEntry>("agents_save", { name, raw });
}

export async function agentsDelete(path: string): Promise<void> {
  await invoke<void>("agents_delete", { path });
}

export async function agentsTemplate(
  name: string,
  description: string,
  systemPrompt: string,
  avatar?: number,
  modelTags?: string[],
): Promise<string> {
  return invoke<string>("agents_template", {
    name,
    description,
    systemPrompt,
    avatar: avatar ?? null,
    modelTags: modelTags ?? null,
  });
}

export async function permissionList(): Promise<PermissionRule[]> {
  return invoke<PermissionRule[]>("permission_list");
}

export async function permissionSave(rules: PermissionRule[]): Promise<void> {
  await invoke<void>("permission_save", { rules });
}

export type PermissionMode = "agent" | "plan" | "debug" | "ask";

export async function permissionModeGet(): Promise<PermissionMode> {
  return invoke<PermissionMode>("permission:mode-get");
}

export async function permissionModeSet(mode: PermissionMode): Promise<void> {
  await invoke<void>("permission:mode-set", mode);
}

export async function sessionSearch(
  query: string,
  cwd?: string,
  limit?: number,
): Promise<SearchHit[]> {
  return invoke<SearchHit[]>("session_search", { query, cwd: cwd ?? null, limit: limit ?? null });
}

export async function rewindPoints(sessionId: string): Promise<RewindPoint[]> {
  return invoke<RewindPoint[]>("rewind_points", { sessionId });
}

export async function rewindExecute(
  sessionId: string,
  targetPromptIndex: number,
  mode?: string,
  force?: boolean,
): Promise<void> {
  await invoke<void>("rewind_execute", {
    sessionId,
    targetPromptIndex,
    mode: mode ?? null,
    force: force ?? null,
  });
}

export interface FileDecisionRecord {
  path: string;
  action: "keep" | "undo";
  toolCallIds: string[];
  decidedAt: number;
}

export interface SessionFileDecisionsResponse {
  decisions: FileDecisionRecord[];
  snapshotPaths: string[];
}

export async function sessionFileDecisions(
  sessionId: string,
  cwd?: string,
): Promise<SessionFileDecisionsResponse> {
  return invoke<SessionFileDecisionsResponse>("session:file-decisions", {
    sessionId,
    ...(cwd ? { cwd } : {}),
  });
}

export async function sessionKeepFile(
  sessionId: string,
  filePath?: string,
  options?: {
    cwd?: string;
    toolCallIds?: readonly string[];
    files?: ReadonlyArray<{ filePath: string; toolCallIds?: readonly string[] }>;
  },
): Promise<{ ok: boolean; cleared: number }> {
  return invoke<{ ok: boolean; cleared: number }>("session:keep-file", {
    sessionId,
    ...(filePath ? { filePath } : {}),
    ...(options?.cwd ? { cwd: options.cwd } : {}),
    ...(options?.toolCallIds ? { toolCallIds: options.toolCallIds } : {}),
    ...(options?.files ? { files: options.files } : {}),
  });
}

export async function sessionUndoFile(
  sessionId: string,
  filePath: string,
  options?: { cwd?: string; toolCallIds?: readonly string[] },
): Promise<{ ok: boolean; restored: boolean; deleted: boolean; path?: string }> {
  return invoke<{ ok: boolean; restored: boolean; deleted: boolean; path?: string }>("session:undo-file", {
    sessionId,
    filePath,
    ...(options?.cwd ? { cwd: options.cwd } : {}),
    ...(options?.toolCallIds ? { toolCallIds: options.toolCallIds } : {}),
  });
}

export async function sessionFork(sessionId: string, cwd?: string): Promise<string> {
  return invoke<string>("session_fork", { sessionId, cwd: cwd ?? null });
}

export async function commandsList(): Promise<SlashCommand[]> {
  return invoke<SlashCommand[]>("agent:commands-list");
}

export async function promptHistory(limit?: number): Promise<string[]> {
  return invoke<string[]>("prompt_history", { limit: limit ?? null });
}

import { progressSnapshot, type ProgressRun } from "./progressRuns";

export interface MultiSurfaceSessionLeaseResult { ok: true; sessionId: string; surfaceId: string; generation: number; shared: boolean; }
export interface MultiSurfaceSessionLeaseError { ok: false; code: "disposed" | "generation-mismatch" | "duplicate-release" | "unknown-session"; message: string; }
export type MultiSurfaceSessionAcquireResult = MultiSurfaceSessionLeaseResult | MultiSurfaceSessionLeaseError;
export type MultiSurfaceSessionReleaseResult = { ok: true; released: boolean } | MultiSurfaceSessionLeaseError;
export interface MultiSurfaceSessionState { sessionId: string; surfaces: string[]; refCount: number; generation: number; }
export async function multiSurfaceSessionAcquire(sessionId: string, surfaceId: string): Promise<MultiSurfaceSessionAcquireResult> { return invoke("agent:session-surface-acquire", { sessionId, surfaceId }); }
export async function multiSurfaceSessionRelease(sessionId: string, surfaceId: string, generation?: number): Promise<MultiSurfaceSessionReleaseResult> { return invoke("agent:session-surface-release", { sessionId, surfaceId, ...(generation === undefined ? {} : { generation }) }); }
export async function multiSurfaceSessionList(sessionId?: string): Promise<MultiSurfaceSessionState[]> { return invoke("agent:session-surface-list", sessionId === undefined ? undefined : { sessionId }); }

export async function progressRunsGet(): Promise<ProgressRun[]> { return invoke<ProgressRun[]>("progress:list"); }
export function progressRunCancel(runId: string): Promise<ProgressRun | null> { return invoke("progress:cancel", { runId }); }
export function progressRunRetry(runId: string): Promise<ProgressRun | null> { return invoke("progress:retry", { runId }); }

export async function tasksList(): Promise<RunningTask[]> {
  return invoke<RunningTask[]>("tasks_list");
}

export async function tasksListForSession(sessionId: string): Promise<SessionTask[]> {
  return invoke<SessionTask[]>("tasks:list", { sessionId });
}

export async function tasksAddForSession(sessionId: string, title: string): Promise<{ id: string }> {
  return invoke<{ id: string }>("tasks:add", { sessionId, title });
}

export async function tasksUpdateForSession(
  sessionId: string,
  id: string,
  patch: { status?: string },
): Promise<{ id: string } | null> {
  return invoke<{ id: string } | null>("tasks:update", { sessionId, id, patch });
}

export async function tasksDeleteForSession(sessionId: string, id: string): Promise<void> {
  await invoke<void>("tasks:delete", { sessionId, id });
}

export async function tasksClearCompleted(sessionId: string): Promise<void> {
  await invoke<void>("tasks:clear-completed", { sessionId });
}

export async function taskKill(taskId: string): Promise<void> {
  await invoke<void>("task_kill", { taskId });
}

export async function folderTrustIsTrusted(cwd: string): Promise<boolean> {
  return Boolean(await invoke<boolean>("folder-trust:is-trusted", cwd));
}

export async function folderTrustRespond(cwd: string, trusted: boolean): Promise<void> {
  await invoke<void>("folder_trust_respond", { cwd, trusted });
}

export async function togglePlanMode(_sessionId: string, _enabled: boolean): Promise<void> {

  return;
}

export async function internalReload(kind: "mcp_all" | "mcp_project" | "skills" | "models"): Promise<void> {
  await invoke<void>("internal_reload", { kind });
}

export async function inspirationGenerate(
  category: string,
  cwd?: string,
  count?: number,
): Promise<InspirationStarted> {
  return invoke<InspirationStarted>("inspiration_generate", {
    request: { category, cwd: cwd ?? null, count: count ?? null },
  });
}

export async function agentsDefaultsGet(): Promise<AgentDefaults> {
  return invoke<AgentDefaults>("agents_defaults_get");
}

export async function agentsDefaultsSave(defaults: AgentDefaults): Promise<void> {
  await invoke<void>("agents_defaults_save", { defaults });
}

export interface ExtensionPolicyConfig {
  allowlistPackageNames: string[];
  denylistPackageNames: string[];
}

export async function extensionPolicyGet(): Promise<ExtensionPolicyConfig> {
  return invoke<ExtensionPolicyConfig>("agent:extension-policy-get");
}

export async function extensionPolicySave(config: ExtensionPolicyConfig): Promise<{ ok: true; policy: ExtensionPolicyConfig }> {
  return invoke("agent:extension-policy-save", config);
}

import type {
  MarketplaceActionResult,
  MarketplaceListResponse,
  PluginsListResponse,
} from "@app/shared-types";

export async function pluginsList(sessionId?: string): Promise<PluginsListResponse> {
  return invoke<PluginsListResponse>("plugins_list", { sessionId: sessionId ?? null });
}

export async function pluginsAction(
  sessionId: string,
  action: unknown,
): Promise<unknown> {
  return invoke("plugins_action", { sessionId, action });
}

export async function reloadPiExtensions(): Promise<unknown[]> {
  return invoke<unknown[]>("agent:extensions-reload");
}

export interface NeedsReviewPendingEntry {
  id: string;
  packageName?: string;
  reason: string;
  requestedAt: string;
}

export interface NeedsReviewStateSummary {
  pending: NeedsReviewPendingEntry[];
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
}

export async function agentNeedsReviewState(): Promise<NeedsReviewStateSummary> {
  return invoke<NeedsReviewStateSummary>("extension:needs-review-state");
}

export interface NeedsReviewDecisionResult {
  ok: boolean;
  id: string;
   
  state: "allow" | "deny" | "pending";
  summary: NeedsReviewStateSummary;
}

export async function agentApproveNeedsReview(id: string): Promise<NeedsReviewDecisionResult> {
  return invoke<NeedsReviewDecisionResult>("extension:approve-needs-review", { id });
}

export async function agentRejectNeedsReview(id: string): Promise<NeedsReviewDecisionResult> {
  return invoke<NeedsReviewDecisionResult>("extension:reject-needs-review", { id });
}

export async function marketplaceList(sessionId?: string): Promise<MarketplaceListResponse> {
  return invoke<MarketplaceListResponse>("marketplace_list", { sessionId: sessionId ?? null });
}

export async function marketplaceAction(
  sessionId: string | null | undefined,
  action: unknown,
): Promise<MarketplaceActionResult> {
  return invoke<MarketplaceActionResult>("marketplace_action", { sessionId: sessionId ?? null, action });
}

export async function exportTextFile(path: string, content: string): Promise<string> {
  return invoke<string>("export_text_file", { path, content });
}

export interface DirEntry {
   
  name: string;
   
  path: string;
   
  kind: string;
   
  size: number;
}

export async function listDir(
  path: string,
  cwd?: string,
  maxEntries?: number,
): Promise<DirEntry[]> {
  return invoke<DirEntry[]>("list_dir", {
    path,
    cwd: cwd ?? null,
    maxEntries: maxEntries ?? null,
  });
}

export interface PiEventListeners {
  unlisten: UnlistenFn;
}

export interface PiExtensionUiEvent {
  sessionId?: string;
  method: string;
  key?: string;
  text?: string;
  value?: string;
  message?: string;
  label?: string;
  visible?: boolean;
  expanded?: boolean;
  title?: string;
  theme?: string;
  supported?: boolean;
  content?: string[];
  options?: unknown;
}

export type SequencedPiPayload = {
  sequence?: number;
  sessionSequence?: number;
  eventVersion?: 1;
  timestamp?: string;
};

export interface PiEventHandlers {
  onUpdate?: (u: SessionUpdate & { __sessionId?: string } & SequencedPiPayload) => void;
  onPermission?: (p: PermissionRequest) => void;
  onComplete?: (p: PromptComplete & SequencedPiPayload) => void;
  onSummary?: (s: SessionSummaryEvent) => void;
  onMcpStatus?: (p: unknown) => void;
  onFolderTrust?: (p: unknown) => void;
  onPlanMode?: (p: unknown) => void;
   
  onRequestResolved?: (p: unknown) => void;
  onPermissionMode?: (p: unknown) => void;
  onModelsUpdate?: (p: unknown) => void;
  onTaskUpdate?: (p: unknown) => void;
  onQuestion?: (q: QuestionRequest) => void;
  onAgentDied?: (p: { reason: string }) => void;
  onSubagent?: (e: SubagentLiveEvent) => void;
  onTurnError?: (e: TurnErrorEvent & SequencedPiPayload) => void;
  onExtensionUi?: (event: PiExtensionUiEvent) => void;
  onPluginEvent?: (event: AppPluginEvent) => void;
}

export interface PiEventDelivery {
  channel: string;
  payload: unknown;
  dispatch: () => void;
}

export interface SubscribePiEventsOptions {
  updateTransport?: "auto" | "ipc" | "port";
  eventGate?: (delivery: PiEventDelivery) => boolean;
}

function normalizedPiUpdate(raw: unknown): (SessionUpdate & { __sessionId?: string } & SequencedPiPayload) | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const asRecord = raw as Record<string, unknown>;
  const { sessionId, traceId, ...update } = asRecord;
  const sessionIdText = typeof sessionId === "string" ? sessionId : undefined;
  const traceIdText = typeof traceId === "string" ? traceId : undefined;
  recordReceipt("update", { sessionId: sessionIdText, traceId: traceIdText, ...update });
  const out = update as SessionUpdate & { __sessionId?: string } & SequencedPiPayload;
  out.__sessionId = sessionIdText;
  return out;
}

export function dispatchPiEvent(handlers: PiEventHandlers, channel: string, payload: unknown): void {
  if (channel === "pi://update") {
    const update = normalizedPiUpdate(payload);
    if (update) handlers.onUpdate?.(update);
  } else if (channel === "pi://complete") {
    handlers.onComplete?.(payload as PromptComplete & SequencedPiPayload);
  } else if (channel === "pi://turn-error") {
    handlers.onTurnError?.(payload as TurnErrorEvent & SequencedPiPayload);
  }
}

export async function subscribePiEvents(handlers: PiEventHandlers, options?: SubscribePiEventsOptions): Promise<UnlistenFn> {
	ensureRendererRpcChannel();
	const unlisteners: UnlistenFn[] = [];
  const deliver = (channel: string, payload: unknown, dispatch: () => void): void => {

    const handled = options?.eventGate?.({ channel, payload, dispatch });
    if (handled !== true) dispatch();
  };
  const wire = async <T>(event: string, cb: ((p: T) => void) | undefined) => {
    if (!cb) return;
    const eventName = event.replace(/^pi:\/\//, "");
    unlisteners.push(
      await listen<T>(event, (e) => {

        const payload = e.payload;
        deliver(event, payload, () => {
          try {
            recordReceipt(eventName, payload as { traceId?: string; sessionId?: string; [k: string]: unknown });
            cb(payload);
          } catch (error) {
            console.error(`[App] ${event} handler threw:`, error);

          }
        });
      }),
    );
  };

  const acceptUpdate = (raw: unknown, source: "ipc" | "port"): void => {
     
    if (!raw || typeof raw !== "object") return;
    const payload = raw;
    deliver("pi://update", payload, () => {
      try {
        const update = normalizedPiUpdate(payload);
        if (update) handlers.onUpdate?.(update);
      } catch (error) {
        console.error(`[App] pi://update (${source}) handler threw:`, error);
      }
    });
  };
  if (handlers.onUpdate) {
    const transport = options?.updateTransport ?? "auto";
    if (transport === "port" || transport === "auto") {
      const unlisten = await openPiStream((batch) => {
        const events = batch && typeof batch === "object" && Array.isArray((batch as { events?: unknown }).events)
          ? (batch as { events: unknown[] }).events
          : [batch];
        for (const event of events) acceptUpdate(event, "port");
      });
      if (unlisten) {
        unlisteners.push(unlisten);
      } else {

        unlisteners.push(
          await listen<SessionUpdate & { sessionId?: string; traceId?: string }>("pi://update", (e) => acceptUpdate(e.payload, "ipc")),
        );
      }
    } else {
      unlisteners.push(
        await listen<SessionUpdate & { sessionId?: string; traceId?: string }>("pi://update", (e) => acceptUpdate(e.payload, "ipc")),
      );
    }
  }
  await wire<PermissionRequest>("pi://permission", handlers.onPermission);
  await wire<PromptComplete>("pi://complete", handlers.onComplete);
  await wire<SessionSummaryEvent>("pi://summary", handlers.onSummary);
  await wire("pi://mcp-status", handlers.onMcpStatus);
  await wire("pi://folder-trust", handlers.onFolderTrust);
  await wire("pi://plan-mode", handlers.onPlanMode);
  await wire("pi://request-resolved", handlers.onRequestResolved);
  await wire("pi://permission-mode", handlers.onPermissionMode);
  await wire("pi://models-update", handlers.onModelsUpdate);
  await wire("pi://task-update", handlers.onTaskUpdate);
  await wire<QuestionRequest>("pi://question", handlers.onQuestion);
  await wire<{ reason: string }>("pi://agent-died", handlers.onAgentDied);
  await wire<SubagentLiveEvent>("pi://subagent", handlers.onSubagent);
  await wire<TurnErrorEvent>("pi://turn-error", handlers.onTurnError);
  await wire<PiExtensionUiEvent>("pi://extension-ui", handlers.onExtensionUi);
  if (handlers.onPluginEvent) unlisteners.push(await agentOnPluginEvent(handlers.onPluginEvent));

  return () => unlisteners.forEach((u) => u());
}

export type ExecutionScope =
  | "full_access"
  | "ask";

export type SessionExecutionTarget =
  | { kind: "local" }
  | { kind: "worktree"; path: string; branch?: string }
  | { kind: "ssh"; host: string; user?: string; port: number; remotePath: string; label?: string };

function normalizeClientScope(raw: unknown): ExecutionScope {
  if (raw === "full_access" || raw === "desktop") {
    return "full_access";
  }
  return "ask";
}

export async function piGetExecutionScope(sessionId?: string | null): Promise<ExecutionScope> {
  const sid = typeof sessionId === "string" && sessionId && !sessionId.startsWith("__pending_") ? sessionId : undefined;
  try {
    const res = await invoke<{ scope?: string }>("app:channel", {
      channel: "permission",
      command: "getScope",
      ...(sid ? { arg: { sessionId: sid } } : {}),
    });
    return normalizeClientScope(res?.scope);
  } catch {
    try {
      const res = await invoke<{ scope?: string }>("permission:get-scope", sid ? { sessionId: sid } : {});
      return normalizeClientScope(res?.scope);
    } catch {
      return "ask";
    }
  }
}

export async function piSetExecutionScope(
  scope: ExecutionScope,
  sessionId?: string | null,
): Promise<ExecutionScope> {
  const sid = typeof sessionId === "string" && sessionId && !sessionId.startsWith("__pending_") ? sessionId : undefined;
  let res: { scope?: string } | undefined;
  try {
    res = await invoke<{ scope?: string }>("app:channel", {
      channel: "permission",
      command: "setScope",
      arg: { scope, ...(sid ? { sessionId: sid } : {}) },
    });
  } catch {
    res = await invoke<{ scope?: string }>("permission:set-scope", { scope, ...(sid ? { sessionId: sid } : {}) });
  }
  const next = normalizeClientScope(res?.scope);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("app:execution-scope-changed", { detail: { scope: next, sessionId: sid ?? null } }),
    );
  }
  return next;
}

export async function piGetExecutionTarget(sessionId?: string | null): Promise<SessionExecutionTarget> {
  const sid = typeof sessionId === "string" && sessionId && !sessionId.startsWith("__pending_") ? sessionId : undefined;
  if (!sid) return { kind: "local" };
  try {
    const res = await invoke<{ target?: SessionExecutionTarget }>("startup:get-execution-target", { sessionId: sid });
    return res?.target ?? { kind: "local" };
  } catch {
    return { kind: "local" };
  }
}

export async function piSetExecutionTarget(
  target: SessionExecutionTarget,
  sessionId?: string | null,
): Promise<SessionExecutionTarget> {
  const sid = typeof sessionId === "string" && sessionId && !sessionId.startsWith("__pending_") ? sessionId : undefined;
  if (!sid) return target;
  const res = await invoke<{ target?: SessionExecutionTarget }>("startup:set-execution-target", {
    sessionId: sid,
    target,
  });
  return res?.target ?? target;
}

export interface RendererStorageReadResult<T = unknown> {
  ok: boolean;
  value?: T;
  version?: number;
  error?: string;
}
export interface RendererStorageListEntry<T = unknown> {
  key: string;
  value: T;
  version: number;
}
export interface RendererStorageListResult<T = unknown> {
  ok: boolean;
  values: RendererStorageListEntry<T>[];
  error?: string;
}

export async function rendererStorageRead<T = unknown>(
  namespace: string,
  key: string,
): Promise<RendererStorageReadResult<T>> {
  const res = await invoke<{ ok: boolean; value?: { value: T; version: number }; error?: string }>(
    "storage:renderer-read",
    { namespace, key },
  );
  if (!res.ok) return { ok: false, error: res.error };
  return res.value
    ? { ok: true, value: res.value.value, version: res.value.version }
    : { ok: true };
}

export async function rendererStorageList<T = unknown>(
  namespace: string,
): Promise<RendererStorageListResult<T>> {
  const res = await invoke<{ ok: boolean; values?: Array<{ key: string; value: T; version: number }>; error?: string }>(
    "storage:renderer-list",
    { namespace },
  );
  if (!res.ok || !res.values) return { ok: false, values: [], error: res.error };
  return { ok: true, values: res.values };
}

export async function rendererStorageWrite<T = unknown>(
  namespace: string,
  key: string,
  value: T,
  options: { expectedVersion?: number } = {},
): Promise<RendererStorageReadResult<T>> {
  const res = await invoke<{ ok: boolean; value?: { value: T; version: number }; error?: string; currentVersion?: number }>(
    "storage:renderer-write",
    { namespace, key, value, ...(options.expectedVersion !== undefined ? { expectedVersion: options.expectedVersion } : {}) },
  );
  if (!res.ok) return { ok: false, error: res.error };
  return res.value
    ? { ok: true, value: res.value.value, version: res.value.version }
    : { ok: true };
}

export async function rendererStorageRemove(
  namespace: string,
  key: string,
): Promise<{ ok: boolean; removed: boolean; error?: string }> {
  const res = await invoke<{ ok: boolean; removed: boolean; error?: string }>(
    "storage:renderer-remove",
    { namespace, key },
  );
  return res;
}

export interface ContextMentionHit {
  absPath: string;
  path: string;
  kind: "file" | "folder" | "symbol" | "git" | "problems" | "terminal";
  detail?: string;
}

export async function queryContextMentions(
  query: string,
  cwd?: string,
): Promise<ContextMentionHit[]> {
  return invoke<ContextMentionHit[]>("app:channel", {
    channel: "mention",
    command: "query",
    arg: { query, cwd },
  });
}

export async function setEditorTelemetry(state: {
  activeFile?: string;
  cursorLine?: number;
  selectionPreview?: string;
  openTabs?: Array<{ path: string; label?: string; isActive?: boolean; isDirty?: boolean }>;
  terminalSelection?: string;
  terminalLastCommand?: string;
  searchResultsSummary?: string;
}): Promise<void> {
  await invoke<{ ok: boolean }>("app:channel", {
    channel: "editorAi",
    command: "setEditorState",
    arg: state,
  });
}

export interface EditorDiffData {
  path: string;
  hasBaseline: boolean;
  existedBefore: boolean;
  before: string;
  after: string;
}

export async function getEditorDiffData(
  path: string,
  sessionId?: string,
): Promise<EditorDiffData> {
  return invoke<EditorDiffData>("app:channel", {
    channel: "editorAi",
    command: "diffData",
    arg: { path, sessionId },
  });
}

export async function revertEditedFile(
  path: string,
  sessionId?: string,
): Promise<{ ok: boolean; path: string; restoredExistence: boolean }> {
  return invoke<{ ok: boolean; path: string; restoredExistence: boolean }>("app:channel", {
    channel: "editorAi",
    command: "revertFile",
    arg: { path, sessionId },
  });
}

export async function getGitFileDiffContent(
  cwd: string,
  path: string,
  staged = false,
): Promise<{ path: string; original: string; modified: string }> {
  return invoke<{ path: string; original: string; modified: string }>("app:channel", {
    channel: "editorAi",
    command: "gitDiffContent",
    arg: { cwd, path, staged },
  });
}

export interface EditorInlineEditPayload {
  path: string;
  language: string;
  content: string;
  selectionText?: string;
  startLine: number;
  endLine: number;
  instruction: string;
}

export interface EditorInlineEditResponse {
  originalContent: string;
  modifiedContent: string;
  replacedRange: { startLine: number; endLine: number };
  estimatedInputChars: number;
}

export async function runEditorInlineEdit(
  payload: EditorInlineEditPayload,
): Promise<EditorInlineEditResponse> {
  return invoke<EditorInlineEditResponse>("app:channel", {
    channel: "editorAi",
    command: "inlineEdit",
    arg: payload,
  });
}

export async function requestEditorInlineCompletion(payload: {
  path: string;
  language: string;
  content: string;
  cursorLine: number;
  cursorColumn: number;
}): Promise<{ completion: string }> {
  return invoke<{ completion: string }>("app:channel", {
    channel: "editorAi",
    command: "inlineComplete",
    arg: payload,
  });
}

export type ExternalAgentSourceId = "claude" | "cursor" | "antigravity" | "codex";

export interface DetectedExternalSkill {
  name: string;
  sourcePath: string;
  kind: "directory" | "markdown";
  description?: string;
}

export interface DetectedExternalRule {
  name: string;
  sourcePath: string;
}

export interface DetectedExternalMcp {
  name: string;
  config: Record<string, unknown>;
  hasSecretEnv: boolean;
}

export interface DetectedExternalSessionSummary {
  sessionId?: string;
  cwd?: string;
  updatedAtMs: number;
  goalOrLastUser?: string;
  lastAssistantSummary?: string;
  editedFiles: string[];
  stoppedAtNote?: string;
  artifactPaths: string[];
}

export interface DetectedExternalHandoff {
  id: string;
  source: ExternalAgentSourceId;
  label: string;
  cwd?: string;
  updatedAtMs: number;
  skills: DetectedExternalSkill[];
  rules: DetectedExternalRule[];
  mcpServers: DetectedExternalMcp[];
  sessionSummary?: DetectedExternalSessionSummary;
}

export interface ExecuteExternalHandoffPayload {
  handoff: DetectedExternalHandoff;
  includeSkills?: boolean;
  includeRules?: boolean;
  includeMcp?: boolean;
  includeHandoffDoc?: boolean;
}

export interface ExecuteExternalHandoffResult {
  ok: boolean;
  source: ExternalAgentSourceId;
  cwd?: string;
  targetSkillsDir: string;
  skillsImported: string[];
  rulesImported: string[];
  mcpImported: string[];
  mcpSkipped: string[];
  handoffFilePath?: string;
  handoffMarkdown: string;
  initialPrompt: string;
}

export async function detectExternalHandoffs(cwd?: string): Promise<DetectedExternalHandoff[]> {
  return invoke<DetectedExternalHandoff[]>("app:channel", {
    channel: "handoff",
    command: "detect",
    arg: cwd ? { cwd } : {},
  });
}

export async function executeExternalHandoff(
  payload: ExecuteExternalHandoffPayload,
): Promise<ExecuteExternalHandoffResult> {
  return invoke<ExecuteExternalHandoffResult>("app:channel", {
    channel: "handoff",
    command: "execute",
    arg: payload,
  });
}

export * from "./agentConfigStore";
export * from "./piClientSettings";
