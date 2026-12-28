/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { product } from "@app/product";
import {
  SessionManager,
  createAgentSession,
  ModelRuntime,
} from "@earendil-works/pi-coding-agent";
import type { Model, Usage } from "@earendil-works/pi-ai";

import type { TeamMemberInput, TeamRunner } from "@app/teamTeam";

import { getBrainController } from "../../brain";
import { runGitCommand } from "../../tools/git/core/exec";
import { isWithinRoot } from "../../tools/fs/workspace/paths";
import type { AgentHostState } from "../../agent/stateShape";
import { getAgentRuntimeConfig } from "../../agent/agentRuntimeConfig";
import {
  beginEnterpriseTurn,
  finishEnterpriseTurn,
  type SessionTokenTotals,
} from "../../agent/billingPolicy";
import { assertModelAllowedByLocalLock, resolveRoleModel } from "../../providers/modelRouting";
import { scrubSecretsFromText } from "../../tools/guard/security/secretScrubber";
import { filterToolsForSubagent } from "../common/toolPolicy";

let _state: AgentHostState | null = null;
let _emitPluginEvent: ((type: string, payload: unknown) => void) | null = null;
let _canonicalEventNamespace: ((t: string) => string | undefined) | null = null;
let _createSubagentResourceLoader:
  | ((cwd: string) => Promise<{ getSystemPrompt(): string } | undefined>)
  | null = null;
let _createTaskAwareTool: ((...args: unknown[]) => unknown) | null = null;
let _eventNamespace: ((t: string) => string) | null = null;
let _modelFacingPresetTools: (() => unknown[]) | null = null;
let _persistedSessionPath:
  | ((id: string | undefined) => Promise<string | undefined>)
  | null = null;
let _piHome: (() => string) | null = null;
let _piSessionDir: ((cwd: string) => string) | null = null;
let _runHookPoint:
  | ((
      configs: unknown,
      point: string,
      role: string,
      payload: unknown,
      context: unknown,
      emit: (...args: unknown[]) => unknown,
      shell: any | undefined,
    ) => Promise<{ decision: string; reason?: string; additionalContext: string[] }>)
  | null = null;

export function installTeamRunner(deps: {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
  canonicalEventNamespace: (t: string) => string | undefined;
  createSubagentResourceLoader: (
    cwd: string,
  ) => Promise<{ getSystemPrompt(): string } | undefined>;
  createTaskAwareTool: (...args: unknown[]) => unknown;
  eventNamespace: (t: string) => string;
  modelFacingPresetTools: () => unknown[];
  persistedSessionPath: (id: string | undefined) => Promise<string | undefined>;
  ninsorAgentHome: () => string;
  ninsorAgentSessionDir: (cwd: string) => string;
  runHookPoint: (
    configs: unknown,
    point: string,
    role: string,
    payload: unknown,
    context: unknown,
    emit: (...args: unknown[]) => unknown,
    shell: any | undefined,
  ) => Promise<{ decision: string; reason?: string; additionalContext: string[] }>;
}): void {
  if (deps.state) _state = deps.state;
  if (deps.emitPluginEvent) _emitPluginEvent = deps.emitPluginEvent;
  if (deps.canonicalEventNamespace) _canonicalEventNamespace = deps.canonicalEventNamespace;
  if (deps.createSubagentResourceLoader) _createSubagentResourceLoader = deps.createSubagentResourceLoader;
  if (deps.createTaskAwareTool) _createTaskAwareTool = deps.createTaskAwareTool;
  if (deps.eventNamespace) _eventNamespace = deps.eventNamespace;
  if (deps.modelFacingPresetTools) _modelFacingPresetTools = deps.modelFacingPresetTools;
  if (deps.persistedSessionPath) _persistedSessionPath = deps.persistedSessionPath;
  if (deps.ninsorAgentHome) _piHome = deps.ninsorAgentHome;
  if (deps.ninsorAgentSessionDir) _piSessionDir = deps.ninsorAgentSessionDir;
  if (deps.runHookPoint) _runHookPoint = deps.runHookPoint;
}

export function isTeamRunnerInstalled(): boolean {
  return Boolean(
    _state &&
    _emitPluginEvent &&
    _canonicalEventNamespace &&
    _createSubagentResourceLoader &&
    _createTaskAwareTool &&
    _eventNamespace &&
    _modelFacingPresetTools &&
    _persistedSessionPath &&
    _piHome &&
    _piSessionDir &&
    _runHookPoint,
  );
}

function requireState(): AgentHostState {
  if (!_state) throw new Error("team-runner: installTeamRunner() not called");
  return _state;
}
function requireFn<T>(name: string, fn: T | null): T {
  if (!fn) throw new Error(`team-runner: ${name} not provided`);
  return fn;
}

function assistantMessageText(messages: unknown): string {
  if (!Array.isArray(messages)) return "";
  const assistant = [...messages].reverse().find((message) => (
    message && typeof message === "object" && (message as { role?: unknown }).role === "assistant"
  )) as { content?: unknown } | undefined;
  if (!assistant) return "";
  if (typeof assistant.content === "string") return assistant.content;
  if (!Array.isArray(assistant.content)) return "";
  return assistant.content
    .filter((part) => part && typeof part === "object" && (part as { type?: unknown }).type === "text")
    .map((part) => (part as { text?: unknown }).text)
    .filter((text): text is string => typeof text === "string")
    .join("");
}

const WORKTREE_ROLES = new Set(["coder", "implementer", "tester"]);

function aggregateChildSessionUsage(messages: unknown): Usage {
  const sum: Usage = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
  if (!Array.isArray(messages)) return sum;
  for (const msg of messages) {
    if (!msg || typeof msg !== "object" || (msg as { role?: unknown }).role !== "assistant") continue;
    const u = (msg as { usage?: Partial<Usage> }).usage;
    if (!u || typeof u !== "object") continue;
    sum.input += Number(u.input ?? 0);
    sum.output += Number(u.output ?? 0);
    sum.cacheRead += Number(u.cacheRead ?? 0);
    sum.cacheWrite += Number(u.cacheWrite ?? 0);
    sum.totalTokens += Number(u.totalTokens ?? 0);
    if (u.cost && typeof u.cost === "object") {
      sum.cost.input += Number(u.cost.input ?? 0);
      sum.cost.output += Number(u.cost.output ?? 0);
      sum.cost.cacheRead += Number(u.cost.cacheRead ?? 0);
      sum.cost.cacheWrite += Number(u.cost.cacheWrite ?? 0);
      sum.cost.total += Number(u.cost.total ?? 0);
    }
  }
  return sum;
}

async function provisionIsolatedTeamWorktree(
  baseCwd: string,
  teamId: string,
  memberId: string,
  role: string,
): Promise<{ workerCwd: string; branch?: string; worktreePath?: string }> {
  if (!existsSync(join(baseCwd, ".git"))) return { workerCwd: baseCwd };
  const safeSeg = `${teamId}-${memberId}-${role}`.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  const worktreeBase = resolve(baseCwd, product.dataFolderName, "worktrees");
  const worktreePath = resolve(worktreeBase, `team-${safeSeg}`);
  if (!isWithinRoot(worktreeBase, worktreePath)) return { workerCwd: baseCwd };
  const branch = `${product.applicationName}-team/${safeSeg}-${Date.now().toString(36)}`;
  try {
    await mkdir(worktreeBase, { recursive: true });
    await runGitCommand(["worktree", "add", "-b", branch, "--", worktreePath, "HEAD"], baseCwd);
    return { workerCwd: worktreePath, worktreePath, branch };
  } catch {
    return { workerCwd: baseCwd };
  }
}

function createTeamRunner(modelRuntime: ModelRuntime, cwd: string, getModel: () => Model<any> | undefined): TeamRunner {
  return {
    async runMember(
      input: TeamMemberInput,
      signal: AbortSignal,
    ): Promise<string | { text: string; sessionId?: string; worktreePath?: string; branch?: string; usage?: Usage }> {
      const state = requireState();
      const emitPluginEvent = requireFn("emitPluginEvent", _emitPluginEvent);
      const canonicalEventNamespace = requireFn("canonicalEventNamespace", _canonicalEventNamespace);
      const createSubagentResourceLoader = requireFn("createSubagentResourceLoader", _createSubagentResourceLoader);
      const createTaskAwareToolRaw = requireFn<(...args: unknown[]) => unknown>("createTaskAwareTool", _createTaskAwareTool);
      const eventNamespace = requireFn("eventNamespace", _eventNamespace);
      const modelFacingPresetTools = requireFn("modelFacingPresetTools", _modelFacingPresetTools);
      const persistedSessionPath = requireFn("persistedSessionPath", _persistedSessionPath);
      const ninsorAgentHome = requireFn("ninsorAgentHome", _piHome);
      const ninsorAgentSessionDir = requireFn("ninsorAgentSessionDir", _piSessionDir);
      const runHookPoint = requireFn("runHookPoint", _runHookPoint);

      let model = getModel();
      if (input.provider || input.model) {
        const provider = input.provider ?? (model as { provider?: string } | undefined)?.provider;
        const modelId = input.model ?? (model as { id?: string } | undefined)?.id;
        if (!provider || !modelId) throw new Error("team member model selection requires a provider and model");
        model = modelRuntime.getModel(provider, modelId);
        if (!model) throw new Error(`team member model not found: ${provider}/${modelId}`);
      } else {
        model = await resolveRoleModel(modelRuntime, "worker", model);
      }
      if (!model) throw new Error("no active Pi model for team member");
      if (signal.aborted) throw new Error("team member cancelled");

      const shouldIsolate =
        input.isolatedWorktree === true ||
        (input.isolatedWorktree !== false && WORKTREE_ROLES.has(input.role.toLowerCase()));
      const wtInfo = shouldIsolate
        ? await provisionIsolatedTeamWorktree(cwd, input.teamId, input.memberId, input.role)
        : { workerCwd: cwd };
      const workerCwd = wtInfo.workerCwd;

      const allModelTools = modelFacingPresetTools() as Array<{ name: string }>;
      const allowedModelTools = filterToolsForSubagent(allModelTools, {
        tools: input.tools,
        readOnly: input.readOnly,
      });
      const customTools = (allowedModelTools as unknown[]).map((tool) =>
        (createTaskAwareToolRaw as unknown as (tool: unknown, signalProvider: unknown) => unknown)(
          tool,
          (toolCallId: string) => state.runningTasks.get(toolCallId)?.abortController?.signal,
        ),
      );
      const resourceLoader = await createSubagentResourceLoader(workerCwd);
      const presetPrompt = state.presetSessionRuntime?.modelFacingSystemPrompt.trim();
      const customToolNames = (customTools as { name: string }[]).map((tool: any) => tool.name);
      const parentSessionId = state.session?.sessionId;
      const parentSessionPath = await persistedSessionPath(parentSessionId);
      const brain = getBrainController();
      const forkedPrep = brain
        ? await brain.subagents.prepareContext({
            parentThreadId: parentSessionId ?? "default",
            taskPrompt: input.goal,
            forked: input.forkedContext !== false,
          }).catch(() => undefined)
        : undefined;
      if (brain) {
        brain.expectedReplies.expectReply({
          threadId: parentSessionId ?? "default",
          targetId: input.memberId,
          label: `team:${input.teamId}:${input.role}`,
        });
      }
      const { session } = await (createAgentSession as any)({
        cwd: workerCwd,
        agentDir: ninsorAgentHome(),
        model,
        modelRuntime,
        sessionManager: SessionManager.create(workerCwd, ninsorAgentSessionDir(workerCwd), {
          ...(parentSessionPath ? { parentSession: parentSessionPath } : {}),
        }),
        tools: customToolNames,
        customTools: customTools as any,
        ...(resourceLoader ? { resourceLoader } : {}),
      });
      const presetToolNames = session.getAllTools().map((tool: any) => tool.name);
      const registeredCustomToolNames = customToolNames.filter((name) => session.getToolDefinition(name) as any !== undefined);
      const presetPromptIncluded = Boolean(presetPrompt && resourceLoader?.getSystemPrompt()?.includes(presetPrompt));
      session.sessionManager.appendCustomEntry("app/subagent", {
          mode: input.persist ? "continuable" : "one-shot",
          role: input.role,
          ...(input.buddyTaskId ? { buddyTaskId: input.buddyTaskId } : {}),
          ...(input.executionId ? { executionId: input.executionId } : {}),
          ...(input.workflowId ? { workflowId: input.workflowId } : {}),
          ...(input.stepId ? { stepId: input.stepId } : {}),
          ...(state.presetSessionRuntime?.id ? { presetId: state.presetSessionRuntime.id } : {}),
        });
      const childController = new AbortController();
      state.continuableSubagents.set(session.sessionId, {
        id: session.sessionId,
        parentSessionId: parentSessionId ?? "",
        session,
        role: input.role,
        mode: input.persist ? "continuable" : "one-shot",
        startedAt: Date.now(),
        controller: childController,
        unsubscribe: () => undefined,
      });
      const runId = `${state.session?.sessionId ?? "root"}:${input.executionId ?? input.teamId}:${input.memberId}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
      const childContext = {
        cwd: workerCwd,
        signal,
        sessionId: session.sessionId,
        transcriptPath: session.sessionManager.getSessionFile(),
      };
      const childPayload = {
        runId,
        id: session.sessionId,
        agentId: session.sessionId,
        sessionId: parentSessionId ?? "",
        agentType: "general-purpose",
        provider: (model as { provider?: string }).provider,
        model: (model as { id?: string }).id,
        api: (model as { api?: string }).api,
        ...(state.presetSessionRuntime?.id ? { presetId: state.presetSessionRuntime.id } : {}),
        modelFacingToolNames: presetToolNames,
        customToolNames,
        registeredCustomToolNames,
        presetPromptIncluded,
        local: true,
        parentSessionId: parentSessionId ?? "",
        teamId: input.teamId,
        memberId: input.memberId,
        role: input.role,
        ...(input.buddyTaskId ? { buddyTaskId: input.buddyTaskId } : {}),
        ...(input.executionId ? { executionId: input.executionId } : {}),
        ...(input.workflowId ? { workflowId: input.workflowId } : {}),
        ...(input.stepId ? { stepId: input.stepId } : {}),
      };
      emitPluginEvent("subagent/start", childPayload);
      let startHookContext = "";
      const chunks: string[] = [];
      const unsubscribe = session.subscribe((event: any) => {
        const payload = event as unknown as Record<string, any>;
        if (payload.type === "message_update" && payload.assistantMessageEvent?.type === "text_delta") chunks.push(String(payload.assistantMessageEvent.delta ?? ""));
        const childEvent = { ...payload, sessionId: session.sessionId, parentSessionId: parentSessionId ?? "", teamId: input.teamId, memberId: input.memberId };
        const eventRecord = emitPluginEvent(eventNamespace(payload.type), childEvent);
        const canonicalType = canonicalEventNamespace(payload.type);
        if (canonicalType) emitPluginEvent(canonicalType, childEvent);
        void eventRecord;
      });
      const abort = () => { void session.abort(); };
      const childRecord = state.continuableSubagents.get(session.sessionId);
      if (childRecord) childRecord.unsubscribe = () => unsubscribe();
      signal.addEventListener("abort", abort, { once: true });
      try {
        const startOutcome = await runHookPoint(
          state.hookConfigs,
          "agent/start",
          "general-purpose",
          childPayload,
          childContext,
          emitPluginEvent as unknown as (...args: unknown[]) => unknown,
          state.context?.get("hookShell") as any | undefined,
        );
        if (startOutcome.decision === "deny") throw new Error(startOutcome.reason ?? "subagent start blocked by hook");
        startHookContext = startOutcome.additionalContext.join("\n\n");
        const schemaInstruction = input.schema === undefined
          ? "Return a concise plain-text result."
          : `Return only valid JSON matching this schema; do not wrap it in markdown:\n${JSON.stringify(input.schema)}`;
        const hookInstruction = startHookContext ? `\n\nAdditional instructions from SubagentStart hooks:\n${startHookContext}` : "";
        const inheritedSection = forkedPrep?.forked && forkedPrep.systemContextBlock
          ? `\n\n${forkedPrep.systemContextBlock}`
          : `\n\n${input.goal}`;
        const rawChildPrompt = `You are the ${input.role} member of team ${input.teamId}${wtInfo.branch ? ` on isolated worktree branch ${wtInfo.branch}` : ""}. Work independently on this goal. ${schemaInstruction}${hookInstruction}${inheritedSection}`;
        assertModelAllowedByLocalLock(model as { provider?: string; id?: string });
        const runtimeCfg = getAgentRuntimeConfig();
        const childPrompt = runtimeCfg.secretScrubberEnabled
          ? scrubSecretsFromText(rawChildPrompt, runtimeCfg.customSecretPatterns).text
          : rawChildPrompt;

        emitPluginEvent("session/input", {
          sessionId: session.sessionId,
          parentSessionId: parentSessionId ?? "",
          teamId: input.teamId,
          memberId: input.memberId,
          provider: childPayload.provider,
          model: childPayload.model,
          api: childPayload.api,
          modelFacingToolNames: presetToolNames,
          customToolNames,
          registeredCustomToolNames,
          presetPromptIncluded,
          text: childPrompt,
        });
        const beforeTokens: SessionTokenTotals = { input: 0, output: 0, total: 0 };
        const reservation = await beginEnterpriseTurn({
          traceId: runId,
          providerId: childPayload.provider,
          modelId: childPayload.model,
          promptText: childPrompt,
          beforeTokens,
        });
        let childPromptSucceeded = false;
        try {
          await session.prompt(childPrompt);
          childPromptSucceeded = true;
        } finally {
          const msgs = (session as unknown as { state?: { messages?: unknown } }).state?.messages;
          const settledUsage = aggregateChildSessionUsage(msgs);
          await finishEnterpriseTurn(reservation, {
            succeeded: childPromptSucceeded,
            afterTokens: {
              input: settledUsage.input,
              output: settledUsage.output,
              total: settledUsage.totalTokens,
            },
          }).catch(() => {});
        }
        const streamedText = chunks.join("").trim();
        const messages = (session as unknown as { state?: { messages?: unknown } }).state?.messages;
        const persistedText = assistantMessageText(messages);
        const resultText = streamedText || persistedText.trim();
        const childUsage = aggregateChildSessionUsage(messages);
        const parentMgr = state.session?.sessionManager as unknown as {
          appendUsage?: (kind: string, provider: string, model: string, usage: Usage, note?: string) => unknown;
        } | undefined;
        if (parentMgr?.appendUsage && childUsage.totalTokens > 0) {
          parentMgr.appendUsage(
            "subagent",
            String(childPayload.provider ?? "unknown"),
            String(childPayload.model ?? "unknown"),
            childUsage,
            `team:${input.teamId}:${input.role}`,
          );
        }
        brain?.expectedReplies.resolveReply(parentSessionId ?? "default", input.memberId, resultText.slice(0, 300));
        return {
          text: resultText,
          sessionId: session.sessionId,
          ...(wtInfo.worktreePath ? { worktreePath: wtInfo.worktreePath } : {}),
          ...(wtInfo.branch ? { branch: wtInfo.branch } : {}),
          usage: childUsage,
        };
      } finally {
        brain?.expectedReplies.resolveReply(parentSessionId ?? "default", input.memberId);
        const stopReason = signal.aborted ? "cancelled" : "completed";
        const stopPayload = { ...childPayload, stopReason };
        await runHookPoint(
          state.hookConfigs,
          "agent/end",
          "general-purpose",
          stopPayload,
          childContext,
          emitPluginEvent as unknown as (...args: unknown[]) => unknown,
          state.context?.get("hookShell") as any | undefined,
        ).catch((error: unknown) => console.warn("[app] subagent stop hook failed", error));
        emitPluginEvent("subagent/end", stopPayload);
        signal.removeEventListener("abort", abort);
        unsubscribe();
        if (!input.persist) {
          state.continuableSubagents.delete(session.sessionId);
          session.dispose();
        }
      }
    },
  };
}

export {
  assistantMessageText,
  createTeamRunner,
};
