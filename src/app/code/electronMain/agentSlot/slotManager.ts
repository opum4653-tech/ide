/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  AgentSlotRegistry,
  type AgentInitOutcome,
  type AgentPromptRequest,
  type AgentPromptResult,
  type AgentProviderDescriptor,
  type AgentProviderFactory,
  type AgentSlotSnapshot,
  type IAgentRuntimeProvider,
  type NormalizedAgentEvent,
} from "@app/platform-agent/common";

export const BUILTIN_AGENT_PROVIDER_DESCRIPTOR: AgentProviderDescriptor = {
  id: "builtin",
  name: "Built-in Coding Agent",
  version: "1.0.0",
  kind: "builtin",
  description: "Pre-bundled modular Brain and portable @app/agent runtime",
  capabilities: {
    streaming: true,
    tools: true,
    subagents: true,
    reasoning: true,
  },
};

export interface BuiltinProviderExtras {
  syncWorkspaceScope?: (force?: boolean) => Promise<void>;
  bindCurrentSessionToTenant?: (tenantId?: string) => Promise<unknown>;
  ensureHarnessAttached?: () => Promise<unknown>;
}

/**
 * Main-software process boundary hosting the active swappable AI agent slot.
 * Keeps Electron Main, window lifecycle, LSP, files, terminal, and UI operable even
 * when no agent is attached (`activeProvider === null`) or when another provider is swapped in.
 */
export class MainAgentSlotManager {
  readonly registry = new AgentSlotRegistry();
  private builtinRegistered = false;
  private rendererEventSender: ((channel: string, payload: unknown) => void) | null = null;
  private unsubscribeEvents: (() => void) | null = null;
  private readonly builtinActivationListeners = new Set<() => void>();

  setRendererEventSender(sender: ((channel: string, payload: unknown) => void) | null): void {
    this.rendererEventSender = sender;
    if (sender && !this.unsubscribeEvents) {
      this.unsubscribeEvents = this.registry.subscribeEvents((event: NormalizedAgentEvent) => {
        this.rendererEventSender?.("app://agent-slot-event", event);
      });
    } else if (!sender && this.unsubscribeEvents) {
      this.unsubscribeEvents();
      this.unsubscribeEvents = null;
    }
  }

  ensureBuiltinRegistered(): void {
    if (this.builtinRegistered) return;
    this.builtinRegistered = true;
    this.registry.registerProvider(BUILTIN_AGENT_PROVIDER_DESCRIPTOR, async () => {
      const mod = await import("../host/agent/providers/nativeProvider");
      return mod.createNativeAgentProvider();
    });
  }

  registerExternalProvider(descriptor: AgentProviderDescriptor, factory: AgentProviderFactory): void {
    this.registry.registerProvider(descriptor, factory);
  }

  async unregisterProvider(providerId: string): Promise<void> {
    await this.registry.unregisterProvider(providerId);
  }

  async bootDefault(options?: { agentDisabled?: boolean }): Promise<AgentSlotSnapshot> {
    this.ensureBuiltinRegistered();
    if (options?.agentDisabled) {
      return this.registry.selectProvider(null, "Standalone software mode (APP_AGENT_DISABLED=1)");
    }
    if (!this.registry.getActiveProviderId()) {
      return this.selectProvider("builtin");
    }
    return this.registry.getSnapshot();
  }

  listProviders(): readonly AgentProviderDescriptor[] {
    this.ensureBuiltinRegistered();
    return this.registry.listProviders();
  }

  getSnapshot(): AgentSlotSnapshot {
    this.ensureBuiltinRegistered();
    return this.registry.getSnapshot();
  }

  getActiveProvider(): IAgentRuntimeProvider | null {
    return this.registry.getActiveProvider();
  }

  getActiveProviderId(): string | null {
    return this.registry.getActiveProviderId();
  }

  hasActiveProvider(): boolean {
    return this.registry.getActiveProvider() !== null;
  }

  hasBuiltinActive(): boolean {
    return this.registry.getActiveProviderId() === "builtin";
  }

  isBusy(): boolean {
    return this.registry.isBusy();
  }

  getActiveCwd(): string | undefined {
    return this.registry.getActiveProvider()?.getCwd();
  }

  onBuiltinActivated(listener: () => void): () => void {
    this.builtinActivationListeners.add(listener);
    if (this.hasBuiltinActive()) {
      queueMicrotask(() => listener());
    }
    return () => {
      this.builtinActivationListeners.delete(listener);
    };
  }

  async selectProvider(providerId: string | null, reason?: string): Promise<AgentSlotSnapshot> {
    this.ensureBuiltinRegistered();
    const snapshot = await this.registry.selectProvider(providerId, reason);
    if (snapshot.activeProviderId === "builtin") {
      for (const listener of [...this.builtinActivationListeners]) {
        try {
          listener();
        } catch {
          // Keep slot selection resilient
        }
      }
    }
    return snapshot;
  }

  async initActive(options?: { cwd?: string; traceId?: string }): Promise<AgentInitOutcome> {
    const active = this.registry.getActiveProvider();
    if (!active) {
      return {
        ok: true,
        providerId: null,
        cwd: options?.cwd,
        authenticated: false,
        noAgentActive: true,
        reason: "Standalone workspace mode (no AI agent attached)",
      };
    }
    return active.init(options);
  }

  async sendSlotPrompt(request: AgentPromptRequest): Promise<AgentPromptResult> {
    const active = this.registry.getActiveProvider();
    if (!active) {
      return {
        ok: false,
        error: "No AI agent is active in the agent slot.",
      };
    }
    return active.sendPrompt(request);
  }

  async disposeActive(): Promise<void> {
    const active = this.registry.getActiveProvider();
    if (active) {
      await active.dispose();
    }
  }

  async syncWorkspaceScopeIfSupported(force = false): Promise<void> {
    const active = this.registry.getActiveProvider() as (IAgentRuntimeProvider & BuiltinProviderExtras) | null;
    if (active?.syncWorkspaceScope) {
      await active.syncWorkspaceScope(force);
    }
  }

  async bindTenantIfSupported(tenantId?: string): Promise<void> {
    const active = this.registry.getActiveProvider() as (IAgentRuntimeProvider & BuiltinProviderExtras) | null;
    if (active?.bindCurrentSessionToTenant) {
      await active.bindCurrentSessionToTenant(tenantId);
    }
  }
}

export const slotManager = new MainAgentSlotManager();
