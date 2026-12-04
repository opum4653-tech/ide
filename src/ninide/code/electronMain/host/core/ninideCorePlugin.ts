/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@ninide/cordis";
import * as resources from "../pi/piResources";
import { collaborationRuntime, type CollaborationCapabilityProjection } from "../../collaboration/collaborationRuntime";
import { CallbackCapabilityProvider, OrganizationCapabilityProvider, PersonalProviderRegistry } from "@ninide/collaboration-coordinator";
import { createMcpServerAdapterForRuntime, type McpServerAdapter } from "../../mcp/mcpServerAdapter";
import { createBrowserMcpExporter } from "../agent/tools/browser/mcpBridge";
import { stableDigest, type BuddyArtifact, type BuddyCapability, type BuddyEvidence, type BuddyIdentity } from "@ninide/collaboration-protocol";

export const name = "ninide-core";
export const inject = ["agentHost"] as const;

let collaborationMountCount = 0;
let networkEndpointDisposers: Array<() => void> = [];

function localCapability(identity: BuddyIdentity, id: string, description: string, options: { allowedActions?: string[]; requiredApproval?: "never" | "before_external_commit" | "always" }, invoke: (envelope: import("@ninide/collaboration-protocol").BuddyTaskEnvelope) => Promise<unknown>): CallbackCapabilityProvider {
  const capability: BuddyCapability = {
    id,
    providerId: identity.id,
    description,
    inputSchema: {},
    outputSchema: { type: "object" },
    procedure: [],
      allowedDataScopes: ["room:personal-room", "room:project-*"],
    forbiddenDataScopes: ["secret:prompt", "credential:vault"],
    allowedActions: options.allowedActions ?? ["read:room", "write:artifact"],
    forbiddenActions: ["external:send", "purchase"],
    acceptanceTests: [],
    requiredApproval: options.requiredApproval ?? "never",
    allowDelegation: false,
    maxDelegationDepth: 0,
    visibility: "private",
  };
  return new CallbackCapabilityProvider({
    identity,
      scope: { communityId: "local-community", organizationId: "local-organization", roomId: "personal-room" },
    registrations: [{
      capability,
      invoke: async ({ envelope }) => {
        const value = await invoke(envelope);
        const summary = JSON.stringify(value);
        const artifact: BuddyArtifact = {
          id: `artifact-${envelope.taskId}-${id}`,
          taskId: envelope.taskId,
          kind: "other",
          title: `${description} result`,
          digest: stableDigest(summary),
          visibility: "requester",
        };
        const evidence: BuddyEvidence = {
          id: `evidence-${envelope.taskId}-${id}`,
          taskId: envelope.taskId,
          type: "execution",
          title: `${description} execution evidence`,
          artifactRefs: [artifact.id],
          digest: stableDigest({ capability: id, result: summary }),
          metadata: { providerId: identity.id, resultDigest: artifact.digest },
        };
        return { artifacts: [artifact], evidence: [evidence] };
      },
    }],
  });
}

function localReadCapability(identity: BuddyIdentity, id: string, description: string, invoke: (envelope: import("@ninide/collaboration-protocol").BuddyTaskEnvelope) => Promise<unknown>): CallbackCapabilityProvider {
  return localCapability(identity, id, description, {}, invoke);
}

function createPersonalProviderRegistry(ctx: Context, runner: OrganizationCapabilityProvider): { registry: PersonalProviderRegistry; cards: CollaborationCapabilityProjection[] } {
  const registry = new PersonalProviderRegistry();
  const cards: CollaborationCapabilityProjection[] = [];
  registry.register("buddy-personal-runner", runner);
  const identity: BuddyIdentity = {
    ...collaborationRuntime.snapshot().data.identity,
    id: "buddy-personal-resources",
    handle: "personal-resources",
    displayName: "Personal Resource Buddy",
    trustLevel: "local",
  };
  const email = ctx.get("email") as { digest: (input?: { folder?: string; limit?: number }) => Promise<{ total?: number; unread?: number; needsReply?: unknown[] }> } | undefined;
  if (email) {
    registry.register("email", localReadCapability(identity, "email:digest", "Inbox Digest", async () => {
      const digest = await email.digest({ folder: "inbox", limit: 20 });
      return { total: digest.total ?? 0, unread: digest.unread ?? 0, needsReply: Array.isArray(digest.needsReply) ? digest.needsReply.length : 0 };
    }));
    cards.push({ id: "email:digest", providerId: identity.id, name: "Inbox Digest", source: "pi-extension", visibility: "local", status: "available", contract: { input: "context-refs", output: "artifact-or-message", approval: "before-external-commit" } });
  }

  const task = ctx.get("task") as { list: (sessionId: string) => Promise<unknown[]> } | undefined;
  if (task) {
    registry.register("tasks", localReadCapability(identity, "tasks:list", "Personal Task List", async (envelope) => {
      const sessionId = envelope.input.contextRefs?.find((ref) => ref.startsWith("session:"))?.slice("session:".length) ?? "current";
      const entries = await task.list(sessionId);
      return { sessionId, tasks: entries };
    }));
    cards.push({ id: "tasks:list", providerId: identity.id, name: "Personal Task List", source: "pi-extension", visibility: "local", status: "available", contract: { input: "context-refs", output: "artifact-or-message", approval: "before-external-commit" } });
  }
  const calendar = ctx.get("calendar") as {
    list: (input?: { from?: string; to?: string; roomId?: string; contextRef?: string }) => Promise<unknown[]>;
    create: (input: Record<string, unknown>) => Promise<unknown>;
    updateInRoom: (id: string, roomId: string, patch: Record<string, unknown>) => Promise<unknown>;
    removeInRoom: (id: string, roomId: string) => Promise<unknown>;
  } | undefined;
  if (calendar) {
    registry.register("calendar", localReadCapability(identity, "calendar:list", "Local Calendar Query", async (envelope) => {
      const refs = envelope.input.contextRefs ?? [];
      const roomId = envelope.roomRef;
      if (!roomId) throw new Error("calendar list requires a task room");
      const contextRef = refs.find((ref) => ref.startsWith("context:"));
      return { events: await calendar.list({ roomId, contextRef }) };
    }));
    cards.push({ id: "calendar:list", providerId: identity.id, name: "Local Calendar Query", source: "pi-extension", visibility: "local", status: "available", contract: { input: "context-refs", output: "artifact-or-message", approval: "before-external-commit" } });
    const capabilityInput = (envelope: import("@ninide/collaboration-protocol").BuddyTaskEnvelope): Record<string, unknown> => {
      const value = envelope.input.constraints?.capabilityInput;
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("calendar capability input is required");
      return value as Record<string, unknown>;
    };
    const writeOptions = { allowedActions: ["read:room", "write:artifact", "write:calendar"], requiredApproval: "before_external_commit" as const };
    registry.register("calendar-create", localCapability(identity, "calendar:create", "Create Local Event", writeOptions, async (envelope) => {
      const roomId = envelope.roomRef;
      if (!roomId) throw new Error("calendar create requires a task room");
      const input = capabilityInput(envelope);
      if (input.roomId !== undefined && input.roomId !== roomId) throw new Error("calendar event room must match the task room");
      return calendar.create({ ...input, roomId });
    }));
    registry.register("calendar-update", localCapability(identity, "calendar:update", "Update Local Event", writeOptions, async (envelope) => {
      const input = capabilityInput(envelope);
      const id = typeof input.id === "string" ? input.id : "";
      const patch = input.patch;
      if (!id || !patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("calendar update requires id and patch");
      const roomId = envelope.roomRef;
      if (!roomId) throw new Error("calendar update requires a task room");
      return calendar.updateInRoom(id, roomId, patch as Record<string, unknown>);
    }));
    registry.register("calendar-delete", localCapability(identity, "calendar:delete", "Delete Local Event", writeOptions, async (envelope) => {
      const input = capabilityInput(envelope);
      if (typeof input.id !== "string" || !input.id) throw new Error("calendar delete requires id");
      const roomId = envelope.roomRef;
      if (!roomId) throw new Error("calendar delete requires a task room");
      return calendar.removeInRoom(input.id, roomId);
    }));
    for (const [id, name] of [["calendar:create", "Create Local Event"], ["calendar:update", "Update Local Event"], ["calendar:delete", "Delete Local Event"]] as const) {
      cards.push({ id, providerId: identity.id, name, source: "pi-extension", visibility: "local", status: "available", contract: { input: "context-refs", output: "artifact-or-message", approval: "before-external-commit" } });
    }
  }
  return { registry, cards };
}

export function mountCollaborationRuntime(ctx: Context): () => void {
   
  void import("../../casdoor/buddyIdentityStore").then(({ sharedBuddyIdentityStore }) => {
    const file = sharedBuddyIdentityStore().loadOrCreate();
    collaborationRuntime.updateBuddyIdentity({
      handle: file.handle,
      displayName: file.displayName,
      organizationId: file.organizationId,
      status: file.status,
    });
  }).catch(() => {   });
  const teamRunner = ctx.get("teamRunner") as { runMember: (input: { teamId: string; memberId: string; role: string; goal: string; schema?: unknown }, signal: AbortSignal) => Promise<unknown> } | undefined;
  if (collaborationMountCount === 0 && teamRunner) {
    const scope = { communityId: "local-community", organizationId: "local-organization", roomId: "personal-room" };
    const runner = {
      runner: teamRunner,
      isApprovalGranted: (taskId: string, actions: readonly string[]) => collaborationRuntime.isOrganizationApprovalGranted(taskId, actions),
      emit: (event: Parameters<typeof collaborationRuntime.recordProviderEvent>[0]) => collaborationRuntime.recordProviderEvent(event),
    };
    const organizationProvider = new OrganizationCapabilityProvider({
      identity: {
        ...collaborationRuntime.snapshot().data.identity,
        id: "buddy-org-runner",
        handle: "org-runner",
        displayName: "Org Execution Buddy",
        trustLevel: "org",
      },
      scope,
      allowProjectRooms: true,
      ...runner,
    });
    const personalProvider = new OrganizationCapabilityProvider({
      identity: {
        ...collaborationRuntime.snapshot().data.identity,
        id: "buddy-personal-runner",
        handle: "personal-runner",
        displayName: "Personal Execution Buddy",
        trustLevel: "local",
      },
      scope,
      allowProjectRooms: true,
      ...runner,
    });
    collaborationRuntime.setOrganizationProvider(organizationProvider);
    const personal = createPersonalProviderRegistry(ctx, personalProvider);
    collaborationRuntime.setPersonalProvider(personal.registry);
    collaborationRuntime.setProviderCapabilityCards(personal.cards);
    networkEndpointDisposers = [
      collaborationRuntime.registerProviderNetworkEndpoint(organizationProvider, collaborationRuntime.snapshot().data.identity),
      collaborationRuntime.registerProviderNetworkEndpoint(personalProvider),
    ];
  }
  collaborationMountCount += 1;
  ctx.provide("collaborationRuntime", collaborationRuntime);
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    collaborationMountCount = Math.max(0, collaborationMountCount - 1);
    if (collaborationMountCount !== 0) return;
    networkEndpointDisposers.splice(0).forEach((dispose) => dispose());
    collaborationRuntime.setOrganizationProvider(null);
    collaborationRuntime.setPersonalProvider(null);
  };
}

export function collaborationRuntimeBridge(): { mount: (ctx: Context) => () => void; getRuntime: () => typeof collaborationRuntime } {
  return {
    mount: (ctx) => mountCollaborationRuntime(ctx),
    getRuntime: () => collaborationRuntime,
  };
}

export async function apply(ctx: Context): Promise<() => void> {

  const { mountEmail, EmailProviderRegistry } = await import("@ninide/capability-email");
  const { defaultTaskService } = await import("../agent/mainAgent/core/taskService");

  ctx.provide("task", defaultTaskService());
  ctx.provide("emailKnowledgeContextValidator", { validate: resources.validateKnowledgeContextCitation });

  const emailMcp = ctx.get("mcpClient") as { list?: () => unknown[]; listToolNames?: (serverName: string) => string[]; callTool?: (...args: unknown[]) => Promise<unknown> } | undefined;
  const resolveEmailCredential = async (ref: string) => {
    try {
      const credential = await resources.mcpAuthCredential(ref);
      if (credential?.accessToken) return { accessToken: credential.accessToken, refreshToken: credential.refreshToken, tokenType: credential.tokenType, expiresAt: credential.expiresAt };
    } catch {   }
    return undefined;
  };
  const authorizeEmailCredential = async (ref: string) => {
    await resources.mcpAuthMark(ref, "pending");
  };
  const emailRegistry = new EmailProviderRegistry({
    mcp: emailMcp
      ? {
          list: (emailMcp.list ?? (() => [])) as never,
          callTool: ((emailMcp.callTool as never) ?? (async () => ({ content: [], details: {} }))) as never,
          ...(emailMcp.listToolNames ? { listToolNames: emailMcp.listToolNames } : {}),
        }
      : undefined,
    credentialResolver: { resolve: resolveEmailCredential, authorize: authorizeEmailCredential },
  });
  ctx.provide("emailProviderRegistry", emailRegistry);

  const cleanupCollaboration = mountCollaborationRuntime(ctx);

  let mcpAdapter: McpServerAdapter | undefined;
  let mcpStarted = false;
  if (process.env.NINIDE_MCP_STDIO === "1") {
    try {
      const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
      mcpAdapter = createMcpServerAdapterForRuntime(collaborationRuntime, {
        serverName: "ninide-mcp-bridge",
        serverVersion: process.env.NINIDE_VERSION ?? "0.0.0",
        exporters: [createBrowserMcpExporter()],
      });
      await mcpAdapter.start(new StdioServerTransport());
      mcpStarted = true;
    } catch (error) {
      console.error("[ninide-core] failed to start MCP stdio bridge:", error);
    }
  }

  return async () => {
    if (mcpStarted && mcpAdapter) {
      try { await mcpAdapter.stop(); } catch {   }
    }
    cleanupCollaboration();
  };
}
