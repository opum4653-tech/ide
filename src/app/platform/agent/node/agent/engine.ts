/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from "lru-cache";
import { classifyTurnIntent, pruneToolsForTurnIntent, type PortableExecutionMode } from "../../common/agent/intent";
import {
  createMemoryStoragePort,
  resolveWorkspacePath,
  scrubSensitiveText,
  type AgentHostPorts,
  type StoragePort,
} from "./ports";
import { buildPortableSplitPromptParts, detectModelFamily } from "./promptComposer";
import type {
  AgentInitOutcome,
  AgentPromptRequest,
  AgentPromptResult,
  AgentProviderDescriptor,
  AgentSessionSummary,
  IAgentRuntimeProvider,
  NormalizedAgentEvent,
  ThinkingLevel,
} from "../../common/agent/protocol";
import { TaskLedger } from "./taskLedger";
import { TurnTelemetryTracker, type TurnTelemetryMetrics } from "../../common/agent/telemetry";

export interface ModelTurnCompletionRequest {
  readonly sessionId: string;
  readonly prompt: string;
  readonly systemPrompt: string;
  readonly turnContext: string;
  readonly activeTools: readonly string[];
  readonly thinkingLevel: ThinkingLevel;
  readonly mode: PortableExecutionMode;
  readonly modelId?: string;
  readonly providerId?: string;
  readonly signal: AbortSignal;
}

export interface ModelTurnCompletionResponse {
  readonly text: string;
  readonly thinking?: string;
  readonly stopReason?: string;
  readonly usage?: {
    readonly uncachedInputTokens?: number;
    readonly cachedTokens?: number;
    readonly cacheWriteTokens?: number;
    readonly outputTokens?: number;
    readonly thinkingTokens?: number;
    readonly totalTokens?: number;
  };
}

export type PortableModelTurnRunner = (
  request: ModelTurnCompletionRequest,
) => Promise<ModelTurnCompletionResponse>;

export interface PortableEngineOptions {
  readonly id?: string;
  readonly name?: string;
  readonly version?: string;
  readonly ports: AgentHostPorts;
  readonly runModelTurn: PortableModelTurnRunner;
  readonly defaultTools?: readonly string[];
  readonly defaultThinkingLevel?: ThinkingLevel;
  readonly defaultModelId?: string;
}

const DEFAULT_PORTABLE_TOOLS = [
  "read",
  "readBatch",
  "grep",
  "find",
  "ls",
  "workspace_repomap",
  "searchSubagent",
  "astOutline",
  "edit",
  "multiEdit",
  "write",
  "powershell",
  "bash",
  "taskManage",
  "planSet",
  "toolSearch",
] as const;

const MAX_SESSION_TEXT_CACHE = 100;

/**
 * Self-contained, framework-agnostic coding agent engine (`@app/agent`).
 * Runs headless or inside any host app via `AgentHostPorts` without importing Electron, React,
 * or any IDE-specific package. Preserves the full user `thinkingLevel` across turns while
 * pruning unneeded tool schemas via 0ms intent classification.
 */
export class PortableAgentEngine implements IAgentRuntimeProvider {
  readonly descriptor: AgentProviderDescriptor;
  readonly telemetry = new TurnTelemetryTracker();
  readonly tasks: TaskLedger;

  private readonly ports: AgentHostPorts;
  private readonly storage: StoragePort;
  private readonly runModelTurn: PortableModelTurnRunner;
  private readonly availableTools: readonly string[];
  private readonly defaultThinkingLevel: ThinkingLevel;
  private readonly defaultModelId: string;
  private readonly sessions = new Map<string, AgentSessionSummary>();
  private readonly inflightAborts = new Map<string, AbortController>();
  private readonly listeners = new Set<(event: NormalizedAgentEvent) => void>();
  private readonly stablePromptCache = new LRUCache<string, string>({ max: MAX_SESSION_TEXT_CACHE });
  private activeCwd: string | undefined;
  private disposed = false;

  constructor(options: PortableEngineOptions) {
    this.ports = options.ports;
    this.storage = options.ports.storage ?? createMemoryStoragePort();
    this.runModelTurn = options.runModelTurn;
    this.availableTools = options.defaultTools ?? DEFAULT_PORTABLE_TOOLS;
    this.defaultThinkingLevel = options.defaultThinkingLevel ?? "high";
    this.defaultModelId = options.defaultModelId ?? "portable-default";
    this.activeCwd = options.ports.workspace.getCwd();
    this.tasks = new TaskLedger(this.storage);
    this.descriptor = {
      id: options.id ?? "portableAgent",
      name: options.name ?? "Portable Coding Agent",
      version: options.version ?? "0.1.0",
      kind: "builtin",
      description: "Host-independent portable coding agent engine",
      capabilities: {
        streaming: true,
        tools: true,
        subagents: true,
        reasoning: true,
      },
    };
  }

  async init(options?: { cwd?: string; traceId?: string }): Promise<AgentInitOutcome> {
    if (this.disposed) {
      return {
        ok: false,
        providerId: this.descriptor.id,
        providerName: this.descriptor.name,
        authenticated: false,
        reason: "Engine has been disposed",
      };
    }
    this.activeCwd = options?.cwd?.trim() || this.ports.workspace.getCwd();
    return {
      ok: true,
      providerId: this.descriptor.id,
      providerName: this.descriptor.name,
      cwd: this.activeCwd,
      authenticated: true,
    };
  }

  isBusy(): boolean {
    return this.inflightAborts.size > 0;
  }

  getCwd(): string | undefined {
    return this.activeCwd ?? this.ports.workspace.getCwd();
  }

  resolveSafePath(targetPath: string): string {
    const cwd = this.getCwd();
    if (!cwd) {
      throw new Error("No workspace root is active in WorkspacePort.");
    }
    const resolved = resolveWorkspacePath(cwd, targetPath);
    if (this.ports.policy?.isPathAllowed && !this.ports.policy.isPathAllowed(resolved)) {
      throw new Error(`Policy rejected path access: ${targetPath}`);
    }
    return resolved;
  }

  scrubOutput(raw: string): string {
    const hostScrubbed = this.ports.policy?.scrubText ? this.ports.policy.scrubText(raw) : raw;
    return scrubSensitiveText(hostScrubbed, this.ports.policy?.customSecretPatterns);
  }

  async listSessions(cwd?: string): Promise<readonly AgentSessionSummary[]> {
    const targetCwd = cwd?.trim();
    const list = Array.from(this.sessions.values());
    return targetCwd ? list.filter((s) => s.cwd === targetCwd) : list;
  }

  async createSession(
    cwd: string,
    options?: { modelId?: string; title?: string; traceId?: string },
  ): Promise<{ ok: true; sessionId: string } | { ok: false; error: string }> {
    const cleanCwd = cwd.trim();
    if (!cleanCwd) {
      return { ok: false, error: "Workspace directory is required to create session." };
    }
    const now = Date.now();
    const sessionId = `session-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    this.activeCwd = cleanCwd;
    this.sessions.set(sessionId, {
      sessionId,
      cwd: cleanCwd,
      title: options?.title ?? "New Session",
      modelId: options?.modelId ?? this.defaultModelId,
      createdAt: now,
      updatedAt: now,
    });
    return { ok: true, sessionId };
  }

  async sendPrompt(request: AgentPromptRequest): Promise<AgentPromptResult> {
    if (this.disposed) {
      return { ok: false, error: "Agent engine is disposed" };
    }
    const cwd = request.cwd?.trim() || this.getCwd() || process.cwd();
    let sessionId = request.sessionId?.trim();
    if (!sessionId) {
      const created = await this.createSession(cwd, { modelId: request.modelId });
      if (!created.ok) return { ok: false, error: created.error };
      sessionId = created.sessionId;
    }

    const mode: PortableExecutionMode = request.mode ?? "agent";
    // Thinking preservation invariant: honor caller/user thinkingLevel strictly with zero silencing.
    const preservedThinkingLevel: ThinkingLevel = request.thinkingLevel ?? this.defaultThinkingLevel;
    const intent = classifyTurnIntent(request.prompt, mode);
    const activeTools = pruneToolsForTurnIntent(this.availableTools, mode, intent);
    const modelId = request.modelId ?? this.defaultModelId;
    const providerId = request.providerId ?? this.descriptor.id;
    const family = detectModelFamily(modelId, providerId);

    const promptCacheKey = `${cwd}\u0000${mode}\u0000${family}\u0000${preservedThinkingLevel}`;
    const built = buildPortableSplitPromptParts(
      {
        mode,
        modelId,
        providerId,
        activeTools,
        cwd,
        thinkingLevel: preservedThinkingLevel,
        modelSupportsReasoning: true,
      },
      this.ports.hostAddon,
    );
    const stableSystem = this.stablePromptCache.get(promptCacheKey) ?? built.stableSystem;
    if (!this.stablePromptCache.has(promptCacheKey)) {
      this.stablePromptCache.set(promptCacheKey, stableSystem);
    }

    const controller = new AbortController();
    const externalAbort = () => controller.abort(request.signal?.reason);
    request.signal?.addEventListener("abort", externalAbort, { once: true });
    this.inflightAborts.get(sessionId)?.abort();
    this.inflightAborts.set(sessionId, controller);

    const startedAt = Date.now();
    this.telemetry.beginTurn(sessionId, startedAt);
    this.telemetry.recordEvent(sessionId, { type: "turn_start" }, startedAt);
    this.emit({ type: "status", sessionId, timestamp: startedAt, status: "running" });

    try {
      const response = await this.runModelTurn({
        sessionId,
        prompt: request.prompt,
        systemPrompt: stableSystem,
        turnContext: built.dynamicTurnContext,
        activeTools,
        thinkingLevel: preservedThinkingLevel,
        mode,
        modelId,
        providerId,
        signal: controller.signal,
      });

      const endedAt = Date.now();
      const scrubbedText = this.scrubOutput(response.text ?? "");
      const scrubbedThinking = response.thinking ? this.scrubOutput(response.thinking) : undefined;
      if (scrubbedThinking) {
        this.emit({ type: "thoughtDelta", sessionId, timestamp: endedAt, delta: scrubbedThinking });
      }
      if (scrubbedText) {
        this.emit({ type: "textDelta", sessionId, timestamp: endedAt, delta: scrubbedText });
      }

      this.telemetry.recordEvent(
        sessionId,
        {
          type: "message_end",
          message: {
            role: "assistant",
            stopReason: response.stopReason ?? "stop",
            usage: response.usage
              ? {
                  input: response.usage.uncachedInputTokens ?? 0,
                  cacheRead: response.usage.cachedTokens ?? 0,
                  cacheWrite: response.usage.cacheWriteTokens ?? 0,
                  output: response.usage.outputTokens ?? 0,
                  thinkingTokens: response.usage.thinkingTokens ?? 0,
                  totalTokens: response.usage.totalTokens ?? 0,
                }
              : undefined,
          },
        },
        endedAt,
      );

      const metrics: TurnTelemetryMetrics =
        this.telemetry.recordEvent(
          sessionId,
          { type: "agent_settled", stopReason: response.stopReason ?? "stop" },
          endedAt,
        ) ?? this.telemetry.getSnapshot(sessionId)!;

      const existing = this.sessions.get(sessionId);
      if (existing) {
        this.sessions.set(sessionId, { ...existing, updatedAt: endedAt });
      }

      this.emit({ type: "messageEnd", sessionId, timestamp: endedAt, role: "assistant", text: scrubbedText });
      this.emit({ type: "telemetry", sessionId, timestamp: endedAt, metrics });
      this.emit({ type: "status", sessionId, timestamp: endedAt, status: "finished" });

      return {
        ok: true,
        sessionId,
        text: scrubbedText,
        ...(scrubbedThinking ? { thinking: scrubbedThinking } : {}),
        telemetry: metrics,
      };
    } catch (error) {
      const failedAt = Date.now();
      const rawMessage = error instanceof Error ? error.message : String(error);
      const safeMessage = this.scrubOutput(rawMessage);
      const metrics = this.telemetry.recordEvent(
        sessionId,
        { type: "agent_settled", stopReason: "error", errorMessage: safeMessage },
        failedAt,
      );
      this.emit({ type: "error", sessionId, timestamp: failedAt, message: safeMessage });
      if (metrics) {
        this.emit({ type: "telemetry", sessionId, timestamp: failedAt, metrics });
      }
      this.emit({ type: "status", sessionId, timestamp: failedAt, status: "error" });
      return {
        ok: false,
        sessionId,
        ...(metrics ? { telemetry: metrics } : {}),
        error: safeMessage,
      };
    } finally {
      request.signal?.removeEventListener("abort", externalAbort);
      if (this.inflightAborts.get(sessionId) === controller) {
        this.inflightAborts.delete(sessionId);
      }
    }
  }

  async cancel(sessionId?: string): Promise<void> {
    if (sessionId) {
      this.inflightAborts.get(sessionId)?.abort();
      this.inflightAborts.delete(sessionId);
      return;
    }
    for (const controller of this.inflightAborts.values()) {
      controller.abort();
    }
    this.inflightAborts.clear();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    await this.cancel();
    this.stablePromptCache.clear();
    this.listeners.clear();
  }

  subscribe(listener: (event: NormalizedAgentEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: NormalizedAgentEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

export function createPortableAgentEngine(options: PortableEngineOptions): PortableAgentEngine {
  return new PortableAgentEngine(options);
}
