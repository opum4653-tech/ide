/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  CasdoorAiCapabilities,
  CasdoorCommercialModelCatalog,
  CasdoorGatewayHealth,
  CasdoorMemberRevocation,
  CasdoorSessionBinding,
  CasdoorSessionKind,
  CasdoorTenantHealth,
  CasdoorTenantPolicy,
  CasdoorTenantPolicyPatch,
} from "@ninide/auth-casdoor";
import { casdoorAuth } from "./casdoorAuth";
import { casdoorAudit } from "./casdoorAudit";
import {
  activeContext,
  assertLocalPolicyWritable,
  broadcastCasdoorWebhook,
  broadcastMemberRevocation,
  defaultRuntimePolicy,
  MAX_RESOURCES,
  readStore,
  serialized,
  todayKey,
  writeStore,
  type CasdoorRemoteContext,
  type ResourceStore,
} from "./casdoorResourceStore";

export interface ResourcePolicyHost {
  remoteContext(): CasdoorRemoteContext | null;
  assertPolicyPermission(action: "read" | "write"): void;
  assertLifecyclePermission(): void;
  assertAuditPermission(): Promise<void>;
}

export function buildPolicyAndSessionOperations(host: ResourcePolicyHost) {
  const getRuntimePolicy = async (): Promise<CasdoorTenantPolicy> => {
    const remote = host.remoteContext();
    if (remote) return remote.backend.getRuntimePolicy(remote.token, remote.tenantId);
    const { tenantId } = activeContext();
    const store = await readStore();
    const policy = store.tenantPolicies[tenantId] ?? defaultRuntimePolicy();
    const usage = store.runtimeUsage[tenantId];
    return {
      ...policy,
      tokensUsedToday: usage?.date === todayKey() ? usage.tokens : 0,
      pointsUsedToday: usage?.date === todayKey() ? usage.points ?? 0 : 0,
      pointsReservedToday: usage?.date === todayKey() ? usage.reservedPoints ?? 0 : 0,
    };
  };

  const getAiCapabilities = async (): Promise<CasdoorAiCapabilities | { configured: false }> => {
    const remote = host.remoteContext();
    if (!remote) return { configured: false };
    return remote.backend.getAiCapabilities(remote.token, remote.tenantId);
  };

  return {
    getTenantPolicy: async (): Promise<CasdoorTenantPolicy> => {
      const remote = host.remoteContext();
      if (remote) {
        host.assertPolicyPermission("read");
        return remote.backend.getTenantPolicy(remote.token, remote.tenantId);
      }
      const { tenantId } = activeContext();
      host.assertPolicyPermission("read");
      const store = await readStore();
      return store.tenantPolicies[tenantId] ?? { status: "active", maxResources: MAX_RESOURCES, version: 1, updatedAt: new Date(0).toISOString() };
    },
    getRuntimePolicy,
    getAiCapabilities,
    getCommercialModelCatalog: async (): Promise<CasdoorCommercialModelCatalog | { configured: false }> => {
      const remote = host.remoteContext();
      if (!remote) return { configured: false };
      return remote.backend.getCommercialModelCatalog(remote.token, remote.tenantId);
    },
    assertAiModelCapability: async (modelId: string): Promise<void> => {
      const providerId = modelId.split("/", 1)[0] ?? "";
      if (!providerId.startsWith("new_api")) return;
      const capabilities = await getAiCapabilities();
      if ("configured" in capabilities || capabilities.capabilitySource !== "gateway-config") return;
      const separator = modelId.indexOf("/");
      const modelName = separator >= 0 ? modelId.slice(separator + 1) : modelId;
      const model = capabilities.models.find((entry) => entry.id === modelName || entry.id === modelId);
      if (!model) return;
      const chat = model.capabilities["chat.completions"];
      if (chat?.supported === false) throw new Error(`NEW_API_PROTOCOL_UNSUPPORTED: ${chat.reason ?? "Current model does not support Chat Completions"}`);
    },
    assertRuntimePolicy: async (action: "prompt" | "model" | "mcp", value?: string): Promise<CasdoorTenantPolicy | null> => {
      const status = casdoorAuth.status();
      if (!status.config.configured || status.status !== "signed_in" || !status.tenantContext.activeTenantId) return null;
      const policy = await getRuntimePolicy();
      if (policy.status !== "active" || policy.killSwitch) throw new Error("CASDOOR_RUNTIME_DISABLED: Agent execution is paused for the current tenant");
      if (action === "prompt" && policy.maxTokensPerDay !== undefined && (policy.tokensUsedToday ?? 0) >= policy.maxTokensPerDay) {
        throw new Error("CASDOOR_TOKEN_QUOTA_EXCEEDED: Daily token quota exhausted for the current tenant");
      }
      if (action === "model" && policy.modelAllowlist?.length && (!value || !policy.modelAllowlist.includes(value))) {
        throw new Error(`CASDOOR_MODEL_NOT_ALLOWED: Model ${value ?? "unknown"} is not in the tenant allowlist`);
      }
      if (action === "mcp" && policy.mcpAllowlist?.length && (!value || !policy.mcpAllowlist.includes(value))) {
        throw new Error(`CASDOOR_MCP_NOT_ALLOWED: MCP ${value ?? "unknown"} is not in the tenant allowlist`);
      }
      return policy;
    },
    recordRuntimeUsage: async (tokens: number, points = 0): Promise<CasdoorTenantPolicy | null> => {
      const remote = host.remoteContext();
      if (remote) return remote.backend.recordRuntimeUsage(remote.token, remote.tenantId, tokens, points);
      const status = casdoorAuth.status();
      if (!status.config.configured || status.status !== "signed_in" || !status.tenantContext.activeTenantId) return null;
      const { tenantId } = activeContext();
      return serialized(async () => {
        const store = await readStore();
        const current = store.tenantPolicies[tenantId] ?? defaultRuntimePolicy();
        assertLocalPolicyWritable(current);
        const used = Math.max(0, Math.floor(tokens));
        const pointsUsed = Math.max(0, Math.floor(points));
        const previous = store.runtimeUsage[tenantId];
        const usage: ResourceStore["runtimeUsage"][string] = previous?.date === todayKey()
          ? { date: todayKey(), tokens: previous.tokens + used, points: (previous.points ?? 0) + pointsUsed, ...(previous.reservedPoints ? { reservedPoints: previous.reservedPoints } : {}) }
          : { date: todayKey(), tokens: used, ...(pointsUsed ? { points: pointsUsed } : {}) };
        store.runtimeUsage[tenantId] = usage;
        await writeStore(store);
        return { ...current, tokensUsedToday: usage.tokens, pointsUsedToday: usage.points ?? 0, pointsReservedToday: usage.reservedPoints ?? 0 };
      });
    },
    updateTenantPolicy: async (patch: CasdoorTenantPolicyPatch): Promise<CasdoorTenantPolicy> => {
      const remote = host.remoteContext();
      if (remote) {
        host.assertPolicyPermission("write");
        if (patch.status === "archived") host.assertLifecyclePermission();
        if (patch.status === "active" && (await remote.backend.getTenantPolicy(remote.token, remote.tenantId)).status === "archived") {
          host.assertLifecyclePermission();
        }
        return remote.backend.updateTenantPolicy(remote.token, remote.tenantId, patch);
      }
      const { tenantId, subject } = activeContext();
      host.assertPolicyPermission("write");
      const status = patch.status === undefined ? undefined : patch.status === "active" || patch.status === "suspended" || patch.status === "archived" ? patch.status : undefined;
      const maxResources = patch.maxResources === undefined ? undefined : Number(patch.maxResources);
      if (patch.status !== undefined && !status) throw new Error("Invalid tenant status");
      if (maxResources !== undefined && (!Number.isInteger(maxResources) || maxResources < 1 || maxResources > MAX_RESOURCES)) {
        throw new Error("Invalid tenant resource quota");
      }
      return serialized(async () => {
        const store = await readStore();
        const current = store.tenantPolicies[tenantId] ?? { status: "active" as const, maxResources: MAX_RESOURCES, version: 1, updatedAt: new Date(0).toISOString() };
        if (status === "archived" || current.status === "archived") host.assertLifecyclePermission();
        if (patch.expectedVersion !== undefined && (!Number.isInteger(patch.expectedVersion) || patch.expectedVersion < 1)) throw new Error("Invalid tenant policy version");
        if (patch.expectedVersion !== undefined && patch.expectedVersion !== current.version) {
          throw new Error("TENANT_POLICY_VERSION_CONFLICT: Tenant policy was updated by another administrator; refresh and retry");
        }
        const modelAllowlist = patch.modelAllowlist === undefined ? undefined : [...new Set(patch.modelAllowlist.filter((e): e is string => typeof e === "string").map((e) => e.trim()).filter(Boolean))].slice(0, 256);
        const mcpAllowlist = patch.mcpAllowlist === undefined ? undefined : [...new Set(patch.mcpAllowlist.filter((e): e is string => typeof e === "string").map((e) => e.trim()).filter(Boolean))].slice(0, 256);
        const maxTokensPerDay = patch.maxTokensPerDay === undefined ? undefined : Number(patch.maxTokensPerDay);
        const maxPointsPerDay = patch.maxPointsPerDay === undefined ? undefined : Number(patch.maxPointsPerDay);
        const newApiGroup = patch.newApiGroup === undefined ? undefined : patch.newApiGroup.trim();
        if (patch.modelAllowlist !== undefined && !modelAllowlist) throw new Error("Invalid model allowlist");
        if (patch.mcpAllowlist !== undefined && !mcpAllowlist) throw new Error("Invalid MCP allowlist");
        if (patch.killSwitch !== undefined && typeof patch.killSwitch !== "boolean") throw new Error("Invalid kill switch value");
        if (maxTokensPerDay !== undefined && (!Number.isInteger(maxTokensPerDay) || maxTokensPerDay < 0)) throw new Error("Invalid daily token quota");
        if (maxPointsPerDay !== undefined && (!Number.isSafeInteger(maxPointsPerDay) || maxPointsPerDay < 0)) throw new Error("Invalid daily credit budget");
        if (newApiGroup !== undefined && newApiGroup && !/^[a-zA-Z0-9_.:-]{1,120}$/.test(newApiGroup)) throw new Error("Invalid New API Group");
        const policy: CasdoorTenantPolicy = {
          ...current,
          version: current.version + 1,
          ...(status ? { status } : {}),
          ...(maxResources === undefined ? {} : { maxResources }),
          ...(modelAllowlist === undefined ? {} : { modelAllowlist }),
          ...(mcpAllowlist === undefined ? {} : { mcpAllowlist }),
          ...(patch.killSwitch === undefined ? {} : { killSwitch: patch.killSwitch }),
          ...(maxTokensPerDay === undefined ? {} : { maxTokensPerDay }),
          ...(maxPointsPerDay === undefined ? {} : { maxPointsPerDay }),
          ...(newApiGroup === undefined ? {} : { newApiGroup: newApiGroup || undefined }),
          updatedAt: new Date().toISOString(),
          updatedBy: subject,
        };
        store.tenantPolicies[tenantId] = policy;
        await writeStore(store);
        return policy;
      });
    },
    listTenantAudit: async (limit = 100): Promise<unknown[]> => {
      const remote = host.remoteContext();
      if (remote) {
        if (!casdoorAuth.authorize({ permission: "tenant.audit.read" })) throw new Error("Current account lacks audit read permission");
        return remote.backend.listTenantAudit(remote.token, remote.tenantId, limit);
      }
      await host.assertAuditPermission();
      const events = await casdoorAudit.list(casdoorAuth.status().tenantContext.activeTenantId);
      return events.slice(-Math.max(1, Math.min(500, Math.floor(limit))));
    },
    setMemberRevocation: async (subject: string, revoked: boolean, reason?: string): Promise<CasdoorMemberRevocation> => {
      const remote = host.remoteContext();
      if (!remote) return { subject: subject.trim(), revoked, ...(reason?.trim() ? { reason: reason.trim() } : {}), configured: false };
      if (!casdoorAuth.authorize({ permission: "tenant.lifecycle.write" })) throw new Error("Current account lacks tenant lifecycle permission");
      const result = await remote.backend.setMemberRevocation(remote.token, remote.tenantId, subject, revoked, reason);
      await casdoorAudit.record({ event: "tenant.member-revocation", outcome: "success", tenantId: remote.tenantId, subject: casdoorAuth.status().identity?.subject, resource: `member/${subject.trim()}`, action: revoked ? "revoke" : "restore", reason });
      broadcastMemberRevocation(remote.tenantId, subject.trim(), revoked, reason);
      if (revoked) await casdoorAuth.handleExternalRevocation(remote.tenantId, subject.trim(), reason);
      return result;
    },
    deliverCasdoorWebhook: async (event: { type: string; action: string; organization: string; user?: string; group?: string; role?: string; permission?: string; target?: string }, signatureSecret: string) => {
      const remote = host.remoteContext();
      if (!remote) return { received: event.type, action: event.action, impacted: [] };
      const result = await remote.backend.deliverWebhook(event, signatureSecret);
      broadcastCasdoorWebhook(event, result.impacted);
      if (result.impacted.length > 0) await casdoorAuth.refresh().catch(() => undefined);
      return result;
    },
    listMemberRevocations: async (): Promise<CasdoorMemberRevocation[]> => {
      const remote = host.remoteContext();
      if (!remote) return [];
      if (!casdoorAuth.authorize({ permission: "tenant.lifecycle.write" })) throw new Error("Current account lacks tenant lifecycle permission");
      return remote.backend.listMemberRevocations(remote.token, remote.tenantId);
    },
    registerSession: async (input: { sessionId: string; kind?: CasdoorSessionKind; scopes?: string[]; deviceFingerprint?: string; metadata?: Record<string, string | number | boolean | null> }): Promise<CasdoorSessionBinding> => {
      const remote = host.remoteContext();
      if (!remote) {
        return {
          sessionId: input.sessionId,
          subject: casdoorAuth.status().identity?.subject ?? "anonymous",
          kind: input.kind ?? "desktop",
          scopes: input.scopes ?? [],
          startedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          ...(input.deviceFingerprint ? { deviceFingerprint: input.deviceFingerprint } : {}),
          ...(input.metadata ? { metadata: input.metadata } : {}),
          configured: false,
        } as CasdoorSessionBinding;
      }
      const result = await remote.backend.registerSession(remote.token, remote.tenantId, { sessionId: input.sessionId, kind: input.kind, scopes: input.scopes, deviceFingerprint: input.deviceFingerprint, metadata: input.metadata });
      await casdoorAudit.record({ event: "tenant.session", outcome: "success", tenantId: remote.tenantId, subject: casdoorAuth.status().identity?.subject, resource: `session/${input.sessionId}`, action: "register", reason: input.kind ?? "desktop" });
      return result;
    },
    listSessions: async (limit = 100): Promise<CasdoorSessionBinding[]> => {
      const remote = host.remoteContext();
      if (!remote) return [];
      return remote.backend.listSessions(remote.token, remote.tenantId, limit);
    },
    unregisterSession: async (sessionId: string): Promise<{ removed: boolean }> => {
      const remote = host.remoteContext();
      if (!remote) return { removed: false };
      const result = await remote.backend.unregisterSession(remote.token, remote.tenantId, sessionId);
      await casdoorAudit.record({ event: "tenant.session", outcome: result.removed ? "success" : "deny", tenantId: remote.tenantId, subject: casdoorAuth.status().identity?.subject, resource: `session/${sessionId}`, action: result.removed ? "unregister" : "unregister_missing" });
      return result;
    },
    gatewayHealth: async (): Promise<CasdoorGatewayHealth | { configured: false }> => {
      const remote = host.remoteContext();
      if (!remote) return { configured: false, ok: false, store: "memory", latencyMs: 0, version: "local" };
      return remote.backend.health();
    },
    tenantHealth: async (): Promise<CasdoorTenantHealth | { configured: false }> => {
      const remote = host.remoteContext();
      if (!remote) {
        return {
          configured: false,
          ok: false,
          store: "memory",
          latencyMs: 0,
          version: "local",
          tenantId: casdoorAuth.status().tenantContext.activeTenantId ?? "",
          policy: { status: "active", maxResources: 0, version: 0, killSwitch: false, modelAllowlist: 0, mcpAllowlist: 0, tokensUsedToday: 0, pointsUsedToday: 0 },
          resources: {},
          revokedMembers: 0,
          activeSessions: 0,
          siem: null,
          at: new Date().toISOString(),
        };
      }
      if (!casdoorAuth.status().tenantContext.activeTenantId) throw new Error("No active tenant selected");
      return remote.backend.tenantHealth(remote.token, remote.tenantId);
    },
  };
}
