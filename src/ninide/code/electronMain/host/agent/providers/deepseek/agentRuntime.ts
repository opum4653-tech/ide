/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome } from "@ninide/storage";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import { SessionManager, createAgentSession, type DefaultResourceLoader, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";

import type { AgentHostState } from "../../mainAgent/core/stateShape";
import { defaultAgentWorkspaceDir } from "../../mainAgent/core/hostPaths";

import { createMainLogger, type MainLogger } from "@ninide/logging-main";
let _logger: MainLogger | null = null;
function log(): MainLogger {
  _logger ??= createMainLogger({ serviceName: "ninide-deepseek-agent" });
  return _logger;
}

let listAllPiSessions: <T = unknown>() => any = async () => [];
let persistedSessionPath: (id: string | undefined) => Promise<string | undefined> = async () => undefined;
let piHome: () => string = () => agentHome();
let piSessionDir: (cwd: string) => string = (cwd) => "";
let state: AgentHostState;
let createSubagentResourceLoader:
	(cwd: string) => Promise<{ getSystemPrompt(): string } | undefined> = async () => undefined;
let modelFacingPresetTools: () => unknown[] = () => [];
let createTaskAwareToolLocal: (
  tool: unknown,
  signalFor: (toolCallId: string) => AbortSignal | undefined,
) => unknown = () => undefined;

export type ContinuableSubagentRecord = NonNullable<
  AgentHostState["continuableSubagents"] extends Map<string, infer V> ? V : never
>;

export function installDeepSeekAgentRuntime(deps: {
	listAllPiSessions: <T = unknown>() => any;
	persistedSessionPath: (id: string | undefined) => Promise<string | undefined>;
	piHome: () => string;
	piSessionDir: (cwd: string) => string;
	state: AgentHostState;
	createSubagentResourceLoader: (
		cwd: string,
	) => Promise<{ getSystemPrompt(): string } | undefined>;
	modelFacingPresetTools: () => unknown[];
	createTaskAwareTool?: (
		tool: unknown,
		signalFor: (toolCallId: string) => AbortSignal | undefined,
	) => unknown;
}): void {
	listAllPiSessions = deps.listAllPiSessions as any;
	if (deps.persistedSessionPath) persistedSessionPath = deps.persistedSessionPath;
	if (deps.piHome) piHome = deps.piHome;
	if (deps.piSessionDir) piSessionDir = deps.piSessionDir;
	if (deps.state) state = deps.state;
	if (deps.createSubagentResourceLoader) createSubagentResourceLoader = deps.createSubagentResourceLoader;
	if (deps.modelFacingPresetTools) modelFacingPresetTools = deps.modelFacingPresetTools;
	createTaskAwareToolLocal = deps.createTaskAwareTool ?? (() => undefined);
}
import { createTaskAwareTool, harnessToolErrorResult, harnessToolFailureResult, normalizeHarnessPostResult } from "../../../core/taskAwareTool";
import type { DeepSeekPiAgentRuntime, DeepSeekPiToolHooks, DeepSeekToolDecision, DeepSeekToolExecution } from "../../../../deepseek/deepseekRuntime";

const AGENT_RESERVATION_TTL_MS = 120_000;

async function reserveDeepSeekAgent(sessionId: string, operation: "create" | "resume"): Promise<{ token: string; heartbeatMs: number; renew: () => Promise<void>; release: () => Promise<void> }> {
  if (!sessionId || !/^[A-Za-z0-9._:-]+$/u.test(sessionId)) throw new Error("dsh-agent-loop: invalid session id for reservation");
  const root = join(piHome(), "ninide-agent-reservations");
  await mkdir(root, { recursive: true });
  const path = join(root, `${encodeURIComponent(sessionId)}.lease`);
  const token = randomUUID();
  const now = Date.now();
  const lease = { version: 1, sessionId, operation, token, pid: process.pid, createdAt: now, expiresAt: now + AGENT_RESERVATION_TTL_MS };
  try {
    await writeFile(path, JSON.stringify(lease), { encoding: "utf8", mode: 0o600, flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    try {
      const raw = JSON.parse(await readFile(path, "utf8")) as { expiresAt?: unknown };
      if (typeof raw.expiresAt === "number" && raw.expiresAt <= now) await rm(path, { force: true });
    } catch {
      await rm(path, { force: true }).catch(() => undefined);
    }
    try {
      await writeFile(path, JSON.stringify(lease), { encoding: "utf8", mode: 0o600, flag: "wx" });
    } catch {
      throw Object.assign(new Error(`dsh-agent-loop: session "${sessionId}" is reserved by another process`), { code: "agent-reservation-conflict", sessionId, operation });
    }
  }
  let released = false;
  const renew = async (): Promise<void> => {
    if (released) throw new Error("agent reservation is released");
    let raw: { token?: unknown; expiresAt?: unknown };
    try {
      raw = JSON.parse(await readFile(path, "utf8")) as { token?: unknown; expiresAt?: unknown };
    } catch {
      throw new Error(`agent reservation for "${sessionId}" is missing`);
    }
    if (raw.token !== token || (typeof raw.expiresAt === "number" && raw.expiresAt <= Date.now())) {
      throw new Error(`agent reservation for "${sessionId}" is owned by another process`);
    }
    const temporary = `${path}.${process.pid}.${token}.tmp`;
    await writeFile(temporary, JSON.stringify({ ...lease, expiresAt: Date.now() + AGENT_RESERVATION_TTL_MS }), { encoding: "utf8", mode: 0o600 });
    try {
      await rename(temporary, path);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  };
  return {
    token,
    heartbeatMs: Math.floor(AGENT_RESERVATION_TTL_MS / 3),
    renew,
    release: async () => {
      if (released) return;
      released = true;
      try {
        const raw = JSON.parse(await readFile(path, "utf8")) as { token?: unknown };
        if (raw.token !== token) return;
      } catch {
        return;
      }
      await rm(path, { force: true });
    },
  };
}

async function reserveDeepSeekPreparation(sessionId: string): Promise<{ token: string; heartbeatMs: number; renew: () => Promise<void>; release: () => Promise<void> }> {
	if (!sessionId || !/^[A-Za-z0-9._:-]+$/u.test(sessionId)) throw new Error("dsh-session-persistence: invalid session id for preparation reservation");
	const path = await persistedSessionPath(sessionId);
	if (!path) return {
		token: `memory:${randomUUID()}`,
		heartbeatMs: Math.floor(AGENT_RESERVATION_TTL_MS / 3),
		renew: async () => undefined,
		release: async () => undefined,
	};
	const leasePath = `${path}.ninide-preparation.lease`;
	const token = randomUUID();
	const lease = { version: 1, sessionId, token, pid: process.pid, createdAt: Date.now(), expiresAt: Date.now() + AGENT_RESERVATION_TTL_MS };
	try {
		await writeFile(leasePath, JSON.stringify(lease), { encoding: "utf8", mode: 0o600, flag: "wx" });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		let reclaim = false;
		try {
			const current = JSON.parse(await readFile(leasePath, "utf8")) as { pid?: unknown; expiresAt?: unknown };
			if (typeof current.expiresAt === "number" && current.expiresAt <= Date.now()) {
				if (typeof current.pid !== "number" || current.pid === process.pid) reclaim = true;
				else { try { process.kill(current.pid, 0); } catch (probeError) { reclaim = (probeError as NodeJS.ErrnoException).code !== "EPERM"; } }
			}
		} catch { reclaim = true; }
		if (reclaim) await rm(leasePath, { force: true });
		try {
			await writeFile(leasePath, JSON.stringify(lease), { encoding: "utf8", mode: 0o600, flag: "wx" });
		} catch {
			throw Object.assign(new Error(`dsh-session-persistence: session "${sessionId}" is being prepared by another process`), { code: "preparation-conflict", sessionId });
		}
	}
	let released = false;
	const renew = async (): Promise<void> => {
		if (released) throw new Error("preparation reservation is released");
		const current = JSON.parse(await readFile(leasePath, "utf8")) as { token?: unknown; expiresAt?: unknown };
		if (current.token !== token || (typeof current.expiresAt === "number" && current.expiresAt <= Date.now())) throw new Error(`dsh-session-persistence: preparation reservation for "${sessionId}" was lost`);
		const temporary = `${leasePath}.${process.pid}.${token}.tmp`;
		await writeFile(temporary, JSON.stringify({ ...lease, expiresAt: Date.now() + AGENT_RESERVATION_TTL_MS }), { encoding: "utf8", mode: 0o600 });
		try { await rename(temporary, leasePath); } catch (error) { await rm(temporary, { force: true }).catch(() => undefined); throw error; }
	};
	return {
		token,
		heartbeatMs: Math.floor(AGENT_RESERVATION_TTL_MS / 3),
		renew,
		release: async () => {
			if (released) return;
			released = true;
			try { const current = JSON.parse(await readFile(leasePath, "utf8")) as { token?: unknown }; if (current.token === token) await rm(leasePath, { force: true }); } catch {   }
		},
	};
}

function createDeepSeekHookedTool(tool: ToolDefinition, getHooks?: () => DeepSeekPiToolHooks | undefined, getAgent?: () => unknown): ToolDefinition {
  if (!getHooks) return tool;
  return {
    ...tool,
    async execute(toolCallId, params, signal, onUpdate, extensionContext) {
      const hooks = getHooks();
      if (!hooks) return tool.execute(toolCallId, params, signal, onUpdate, extensionContext);
      const execution: DeepSeekToolExecution = {
        agent: getAgent?.(),
        toolCallId,
        toolName: tool.name,
        args: params,
        signal,
      };
      let decision: DeepSeekToolDecision;
      try {
        decision = await hooks.preExecute?.(execution) ?? { kind: "allow" } satisfies DeepSeekToolDecision;
      } catch (error) {
        return harnessToolFailureResult(error, signal?.aborted ? "ABORTED_BEFORE_DISPATCH" : "TOOL_MIDDLEWARE_FAILURE");
      }
      let result: unknown;
      if (decision.kind === "reject") {
        result = harnessToolErrorResult("TOOL_REJECTED", decision.message ?? "tool call rejected by plugin");
      } else {
        try {
          const next = () => tool.execute(toolCallId, params, signal, onUpdate, extensionContext);
          result = await (hooks.execute ? hooks.execute(execution, next) : next());
        } catch (error) {
          result = harnessToolFailureResult(error, signal?.aborted ? "ABORTED" : "TOOL_MIDDLEWARE_FAILURE");
        }
      }
      let postResult = result;
      if (hooks.postExecute) {
        try {
          postResult = normalizeHarnessPostResult(await hooks.postExecute(execution, result), result);
        } catch (error) {
          postResult = harnessToolFailureResult(error, signal?.aborted ? "ABORTED" : "TOOL_MIDDLEWARE_FAILURE");
        }
      }
      try {
        await hooks.result?.(execution, postResult);
      } catch {
         
      }
      return postResult as Awaited<ReturnType<ToolDefinition["execute"]>>;
    },
  };
}

function deepSeekAgentOptionsModel(provider?: string, modelId?: string): Model<any> | undefined {
  if (!provider && !modelId) return state.model;
  const resolvedProvider = provider ?? state.model?.provider;
  const resolvedModel = modelId ?? state.model?.id;
  if (!resolvedProvider || !resolvedModel) return undefined;
  return state.modelRuntime?.getModel(resolvedProvider, resolvedModel);
}

function deepSeekAgentModel(model: Model<any>, maxTokens?: number): Model<any> {
  if (maxTokens === undefined) return model;
  if (!Number.isSafeInteger(maxTokens) || maxTokens <= 0) {
    throw new Error("dsh-agent-loop: maxTokens must be a positive safe integer");
  }
  return maxTokens === model.maxTokens ? model : { ...model, maxTokens: Math.min(maxTokens, model.maxTokens) };
}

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
  if (state.deepSeekAgents.has(options.sessionId)) throw new Error(`dsh-agent-loop: agent "${options.sessionId}" is already live`);
  const modelRuntime = state.modelRuntime;
  const selectedModel = deepSeekAgentOptionsModel(options.provider, options.model);
  if (!modelRuntime || !selectedModel) throw new Error("dsh-agent-loop: Pi model runtime is unavailable");
  const model = deepSeekAgentModel(selectedModel, options.maxTokens);
  let currentAgent: unknown;
  const toolHooksRef: { current?: DeepSeekPiToolHooks } = {};
  options.signal?.throwIfAborted();
  const cwd = options.cwd ?? state.cwd ?? defaultAgentWorkspaceDir();
  const sessions = await listAllPiSessions();
  const persisted = sessions.find((entry: any) => entry.id === options.sessionId);
  if (options.resume && !persisted) throw new Error(`dsh-agent-loop: persisted session not found: ${options.sessionId}`);
  const sessionManager = persisted
    ? SessionManager.open(persisted.path, undefined, cwd)
    : SessionManager.create(cwd, piSessionDir(cwd), {
        id: options.sessionId,
        ...(options.parentSession ? { parentSession: options.parentSession } : {}),
      });
  const customTools: any[] = modelFacingPresetTools().map((tool: any) => createDeepSeekHookedTool(createTaskAwareTool(
    tool,
    (toolCallId) => state.runningTasks.get(toolCallId)?.abortController?.signal,
  ), () => toolHooksRef.current, () => currentAgent));
  const resourceLoader = await createSubagentResourceLoader(cwd);
  const customToolNames = customTools.map((tool: any) => tool.name);
  const created = await (createAgentSession as any)({
    cwd,
    agentDir: piHome(),
    model,
    modelRuntime,
    sessionManager,
    tools: customToolNames,
    customTools,
    ...(resourceLoader ? { resourceLoader } : {}),
  });
  const session = created.session;
  const listeners = new Set<(event: unknown) => void>();
  const unsubscribe = session.subscribe((event: any) => {

    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch (err) {
        log().warn(
          { err: err instanceof Error ? { name: err.name, message: err.message } : String(err) },
          "deepseek session listener threw; continuing with remaining listeners",
        );
      }
    }
  });
  if (options.seed && options.seed.length > 0 && !persisted) {
    session.sessionManager.appendCustomEntry("deepseek/seed", options.seed);
  }
  session.sessionManager.appendCustomEntry("deepseek/agent", {
    version: 1,
    sessionId: options.sessionId,
    ...(options.provider ? { provider: options.provider } : {}),
    ...(options.model ? { model: options.model } : {}),
  });
  const runtime: DeepSeekPiAgentRuntime = {
    sessionId: session.sessionId,
    cwd,
    get modelId() { return `${session.model?.provider ?? model.provider}/${session.model?.id ?? model.id}`; },
    get messages() { return session.state.messages as unknown[]; },
    get isStreaming() { return session.isStreaming; },
    setModel: async (provider, modelId) => {
      const next = modelRuntime.getModel(provider, modelId);
      if (!next) throw new Error(`dsh-agent-loop: model not found: ${provider}/${modelId}`);
      await session.setModel(next);
    },
    setToolAgent: (agent) => { currentAgent = agent; },
    setToolHooks: (hooks) => { toolHooksRef.current = hooks; },
    prompt: (text) => session.prompt(text),
    steer: (text) => session.steer(text),
    followUp: (text) => session.followUp(text),
    inject: async (text) => { await session.sendCustomMessage({ customType: "deepseek/inject", content: text, display: false }); },
    abort: () => session.abort(),
    waitForIdle: () => session.waitForIdle(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getEntries: () => session.sessionManager.getEntries(),
    appendCustomEntry: (customType, data) => session.sessionManager.appendCustomEntry(customType, data),
    async dispose() {
      const current = state.deepSeekAgents.get(options.sessionId);
      if (current !== runtime) return;
      await session.abort().catch(() => undefined);
      await session.waitForIdle().catch(() => undefined);
      unsubscribe();
      session.dispose();
      state.deepSeekAgents.delete(options.sessionId);
    },
  };
  state.deepSeekAgents.set(options.sessionId, runtime);
  return runtime;
}

async function createDeepSeekAgent(options: Parameters<typeof createDeepSeekAgentRuntime>[0]): Promise<DeepSeekPiAgentRuntime> {
  return createDeepSeekAgentRuntime({ ...options, resume: false });
}

async function resumeDeepSeekAgent(options: Parameters<typeof createDeepSeekAgentRuntime>[0]): Promise<DeepSeekPiAgentRuntime> {
  return createDeepSeekAgentRuntime({ ...options, resume: true });
}

export {
  reserveDeepSeekAgent,
  reserveDeepSeekPreparation,
  createDeepSeekAgent,
  resumeDeepSeekAgent,
};

export async function ensureContinuableSubagent(
  parentSessionId: string,
  childSessionId: string,
): Promise<ContinuableSubagentRecord> {
  const live = state.continuableSubagents.get(childSessionId);
  if (live) {
    if (live.parentSessionId !== parentSessionId || live.mode !== "continuable") {
      throw Object.assign(new Error("subagent address does not match"), { code: "session-not-found" });
    }
    return live as ContinuableSubagentRecord;
  }
  const sessions = await listAllPiSessions();
  const sessionInfo = sessions.find((entry: { id?: string }) => entry.id === childSessionId);
  const parent = sessionInfo
    ? sessions.find((entry: { path?: string }) => entry.path === sessionInfo.parentSessionPath)
    : undefined;
  if (!sessionInfo || parent?.id !== parentSessionId) {
    throw Object.assign(
      new Error(`continuable subagent not found: ${childSessionId}`),
      { code: "lookup-not-found" },
    );
  }
  const manager = SessionManager.open(sessionInfo.path);
  const marker = manager.getEntries().find(
    (entry: { type?: string; customType?: unknown }) =>
      entry.type === "custom" && entry.customType === "ninide/subagent",
  ) as { data?: unknown } | undefined;
  const data = marker?.data && typeof marker.data === "object"
    ? ( marker.data as Record<string, unknown> )
    : undefined;
  if (data?.mode !== "continuable") {
    throw Object.assign(new Error("subagent is not continuable"), { code: "method-unavailable" });
  }
  const modelRuntime = state.modelRuntime;
  const model = state.model;
  if (!modelRuntime || !model) {
    throw Object.assign(new Error("Pi model runtime is unavailable"), { code: "service-unavailable" });
  }
  const presetId = typeof data?.presetId === "string" ? data.presetId : undefined;
  const activePresetId = state.presetSessionRuntime?.id ?? undefined;
  if (presetId && presetId !== activePresetId) {
    throw Object.assign(
      new Error(`subagent preset does not match active preset: ${presetId}`),
      { code: "session-not-found" },
    );
  }
  const resourceLoader = await createSubagentResourceLoader(sessionInfo.cwd);
  const presetTools = modelFacingPresetTools();
  const customTools = (presetTools as unknown[])
    .map((tool) =>
      createTaskAwareToolLocal(
        tool,
        (toolCallId: string) => state.runningTasks.get(toolCallId)?.abortController?.signal,
      ),
    )
    .filter((tool): tool is { name: string } => Boolean(tool));
  const customToolNames = customTools.map((tool) => tool.name);

  const resourceLoaderForPi = resourceLoader
    ? (resourceLoader as unknown as Parameters<typeof createAgentSession>[0] extends infer O ? (O extends { resourceLoader?: infer R } ? R : never) : never)
    : undefined;
  const { session } = await createAgentSession({
    cwd: sessionInfo.cwd,
    agentDir: piHome(),
    model,
    modelRuntime,
    sessionManager: manager,
    tools: customToolNames,
    customTools: customTools as unknown as never,
    ...(resourceLoaderForPi ? { resourceLoader: resourceLoaderForPi } : {}),
  } as Parameters<typeof createAgentSession>[0]);
  const controller = new AbortController();
  const record = {
    id: childSessionId,
    parentSessionId,
    session,
    role: typeof data?.role === "string" ? (data.role as string) : "Subagent",
    mode: "continuable" as const,
    startedAt: Date.now(),
    controller,
    unsubscribe: session.subscribe(() => undefined),
  };
  state.continuableSubagents.set(childSessionId, record);
  return record as ContinuableSubagentRecord;
}
