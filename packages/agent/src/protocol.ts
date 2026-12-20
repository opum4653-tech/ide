/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { PortableExecutionMode } from "./intent";
import type { TurnTelemetryMetrics } from "./telemetry";

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

export interface AgentProviderCapabilitySet {
  readonly streaming: boolean;
  readonly tools: boolean;
  readonly subagents: boolean;
  readonly reasoning: boolean;
}

export interface AgentProviderDescriptor {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly kind: "builtin" | "external" | "mock";
  readonly description?: string;
  readonly capabilities: AgentProviderCapabilitySet;
}

export type AgentSlotStatus = "uninitialized" | "ready" | "busy" | "disabled" | "error";

export interface AgentSlotSnapshot {
  readonly activeProviderId: string | null;
  readonly activeDescriptor: AgentProviderDescriptor | null;
  readonly status: AgentSlotStatus;
  readonly availableProviders: readonly AgentProviderDescriptor[];
  readonly reason?: string;
}

export interface AgentSessionSummary {
  readonly sessionId: string;
  readonly cwd: string;
  readonly title?: string;
  readonly modelId?: string;
  readonly createdAt?: number;
  readonly updatedAt?: number;
}

export interface AgentInitOutcome {
  readonly ok: boolean;
  readonly providerId: string | null;
  readonly providerName?: string;
  readonly cwd?: string;
  readonly authenticated: boolean;
  readonly reason?: string;
  readonly noAgentActive?: boolean;
}

export interface AgentPromptRequest {
  readonly sessionId?: string;
  readonly cwd?: string;
  readonly prompt: string;
  readonly modelId?: string;
  readonly providerId?: string;
  readonly thinkingLevel?: ThinkingLevel;
  readonly mode?: PortableExecutionMode;
  readonly signal?: AbortSignal;
}

export interface AgentPromptResult {
  readonly ok: boolean;
  readonly sessionId?: string;
  readonly text?: string;
  readonly thinking?: string;
  readonly telemetry?: TurnTelemetryMetrics;
  readonly error?: string;
}

export type NormalizedAgentEvent =
  | {
      readonly type: "status";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly status: "running" | "idle" | "finished" | "error";
    }
  | {
      readonly type: "focus";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly focus: string;
    }
  | {
      readonly type: "textDelta";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly delta: string;
    }
  | {
      readonly type: "thoughtDelta";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly delta: string;
    }
  | {
      readonly type: "messageEnd";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly role: "assistant" | "user" | "system";
      readonly text: string;
    }
  | {
      readonly type: "toolStart";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly toolCallId: string;
      readonly toolName: string;
      readonly args?: Readonly<Record<string, unknown>>;
    }
  | {
      readonly type: "toolEnd";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly toolCallId: string;
      readonly toolName: string;
      readonly isError: boolean;
      readonly output?: string;
    }
  | {
      readonly type: "approvalRequested";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly requestId: string;
      readonly toolName: string;
      readonly reason: string;
      readonly risk: "low" | "medium" | "high";
    }
  | {
      readonly type: "telemetry";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly metrics: TurnTelemetryMetrics;
    }
  | {
      readonly type: "slotChanged";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly snapshot: AgentSlotSnapshot;
    }
  | {
      readonly type: "error";
      readonly sessionId: string;
      readonly timestamp: number;
      readonly message: string;
    };

export interface IAgentRuntimeProvider {
  readonly descriptor: AgentProviderDescriptor;
  init(options?: { cwd?: string; traceId?: string }): Promise<AgentInitOutcome>;
  dispose(): Promise<void>;
  isBusy(): boolean;
  getCwd(): string | undefined;
  listSessions(cwd?: string): Promise<readonly AgentSessionSummary[]>;
  createSession(
    cwd: string,
    options?: { modelId?: string; title?: string; traceId?: string },
  ): Promise<{ ok: true; sessionId: string } | { ok: false; error: string }>;
  sendPrompt(request: AgentPromptRequest): Promise<AgentPromptResult>;
  cancel(sessionId?: string): Promise<void>;
  subscribe(listener: (event: NormalizedAgentEvent) => void): () => void;
}

export type AgentProviderFactory = () => Promise<IAgentRuntimeProvider> | IAgentRuntimeProvider;

interface RegisteredProviderEntry {
  readonly descriptor: AgentProviderDescriptor;
  readonly factory: AgentProviderFactory;
}

/**
 * Neutral slot registry decoupling host applications from any specific AI agent runtime.
 * Supports booting with no active agent (`activeProvider === null`), lazy mounting of a
 * default built-in provider, and safe hot-swapping between providers at runtime.
 */
export class AgentSlotRegistry {
  private readonly registry = new Map<string, RegisteredProviderEntry>();
  private activeProviderId: string | null = null;
  private activeProvider: IAgentRuntimeProvider | null = null;
  private activeUnsubscribe: (() => void) | null = null;
  private status: AgentSlotStatus = "disabled";
  private statusReason?: string;
  private readonly slotListeners = new Set<(snapshot: AgentSlotSnapshot) => void>();
  private readonly eventListeners = new Set<(event: NormalizedAgentEvent) => void>();

  registerProvider(descriptor: AgentProviderDescriptor, factory: AgentProviderFactory): void {
    this.registry.set(descriptor.id, { descriptor, factory });
    this.notifySlotListeners();
  }

  async unregisterProvider(providerId: string): Promise<void> {
    if (this.activeProviderId === providerId) {
      await this.selectProvider(null, "Provider unregistered");
    }
    this.registry.delete(providerId);
    this.notifySlotListeners();
  }

  listProviders(): readonly AgentProviderDescriptor[] {
    return Array.from(this.registry.values()).map((entry) => entry.descriptor);
  }

  getActiveProvider(): IAgentRuntimeProvider | null {
    return this.activeProvider;
  }

  getActiveProviderId(): string | null {
    return this.activeProviderId;
  }

  isBusy(): boolean {
    return this.activeProvider?.isBusy() ?? false;
  }

  getSnapshot(): AgentSlotSnapshot {
    const busy = this.activeProvider?.isBusy() ?? false;
    const effectiveStatus: AgentSlotStatus = busy ? "busy" : this.status;
    return {
      activeProviderId: this.activeProviderId,
      activeDescriptor: this.activeProvider?.descriptor ?? null,
      status: effectiveStatus,
      availableProviders: this.listProviders(),
      ...(this.statusReason ? { reason: this.statusReason } : {}),
    };
  }

  subscribeSlotChanges(listener: (snapshot: AgentSlotSnapshot) => void): () => void {
    this.slotListeners.add(listener);
    return () => {
      this.slotListeners.delete(listener);
    };
  }

  subscribeEvents(listener: (event: NormalizedAgentEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  async selectProvider(providerId: string | null, reason?: string): Promise<AgentSlotSnapshot> {
    if (this.activeUnsubscribe) {
      try {
        this.activeUnsubscribe();
      } catch {
        // Best-effort cleanup of prior subscription.
      }
      this.activeUnsubscribe = null;
    }

    if (this.activeProvider) {
      try {
        await this.activeProvider.cancel();
      } catch {
        // Continue teardown even if cancel throws.
      }
      try {
        await this.activeProvider.dispose();
      } catch {
        // Continue teardown even if dispose throws.
      }
      this.activeProvider = null;
      this.activeProviderId = null;
    }

    if (!providerId) {
      this.status = "disabled";
      this.statusReason = reason ?? "No agent provider active";
      const snap = this.getSnapshot();
      this.emitSlotChanged(snap);
      return snap;
    }

    const entry = this.registry.get(providerId);
    if (!entry) {
      this.status = "error";
      this.statusReason = `Unknown agent provider: ${providerId}`;
      const snap = this.getSnapshot();
      this.emitSlotChanged(snap);
      return snap;
    }

    try {
      const instance = await entry.factory();
      this.activeProvider = instance;
      this.activeProviderId = instance.descriptor.id;
      this.status = "ready";
      this.statusReason = undefined;
      this.activeUnsubscribe = instance.subscribe((event) => {
        for (const listener of this.eventListeners) {
          listener(event);
        }
      });
      const snap = this.getSnapshot();
      this.emitSlotChanged(snap);
      return snap;
    } catch (error) {
      this.activeProvider = null;
      this.activeProviderId = null;
      this.status = "error";
      this.statusReason = error instanceof Error ? error.message : String(error);
      const snap = this.getSnapshot();
      this.emitSlotChanged(snap);
      return snap;
    }
  }

  private emitSlotChanged(snapshot: AgentSlotSnapshot): void {
    this.notifySlotListeners();
    const evt: NormalizedAgentEvent = {
      type: "slotChanged",
      sessionId: "slot",
      timestamp: Date.now(),
      snapshot,
    };
    for (const listener of this.eventListeners) {
      listener(evt);
    }
  }

  private notifySlotListeners(): void {
    const snap = this.getSnapshot();
    for (const listener of this.slotListeners) {
      listener(snap);
    }
  }
}
