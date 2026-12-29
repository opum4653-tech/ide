/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from "lru-cache";
import { Throttler } from "../../../../base/common/async.js";
import { wrapIpcHandler } from "../wrap";
import { confirmDangerousAction } from "../nativeConfirm";
import { progressSnapshot, cancelProgress, retryProgress } from "../../../../platform/agent/node/resources/progressRuns";
import { MultiSurfaceSessionRegistry } from "../../../../platform/agent/node/agent/multiSurfaceSession";
import { pluginEventLogCursor } from "../../../../platform/agent/node/extensions/pluginEventLogCursor";

import {
  optionalFiniteInteger,
  recordValue,
  requiredBoolean,
  requiredString,
} from "../validation";
import { parseAgentEventLogQuery } from "@app/platformAgent/common";
import { slotManager } from "../../agent/slotManager";
import type { AgentHostIpcDeps } from "./agentHostDeps";
import { getNeedsReviewGate } from "../../../../platform/agent/node/permissions/needsReviewSingleton";
import { summarizeNeedsReviewState } from "../../../../platform/agent/node/permissions/needsReviewGate";
import { readExtensionPolicyConfig, writeExtensionPolicyConfig } from "../../../../platform/agent/node/extensions/extensionResources";

const rendererPluginEntriesThrottler = new Throttler();
const rendererPluginEntriesCache = new LRUCache<string, readonly unknown[]>({
  max: 2,
  ttl: 5_000,
});

function isSlotDisabled(): boolean {
  return process.env.APP_AGENT_DISABLED === "1" || process.env.APP_STANDALONE === "1" || slotManager.getSnapshot().status === "disabled";
}

export function registerPluginIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;
  const multiSurfaceSessions = new MultiSurfaceSessionRegistry((sessionId, generation) => {
    pluginEventLogCursor.disposeOwner(sessionId);
    return undefined;
  });

  wrapIpcHandler("agent:session-surface-acquire", async (_e, args: unknown) => {
    await ensureAgentHost();
    const input = recordValue(args, "session surface acquire payload");
    const lease = multiSurfaceSessions.acquire(requiredString(input.sessionId, "sessionId"), requiredString(input.surfaceId, "surfaceId"));
    if (!lease.ok) return lease;
    return { sessionId: lease.sessionId, surfaceId: lease.surfaceId, generation: lease.generation, shared: (multiSurfaceSessions.snapshot(lease.sessionId)[0]?.refCount ?? 0) > 1 };

  });
  wrapIpcHandler("agent:session-surface-release", async (_e, args: unknown) => {
    const input = recordValue(args, "session surface release payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    return multiSurfaceSessions.release(
      sessionId,
      requiredString(input.surfaceId, "surfaceId"),
      input.generation === undefined ? undefined : optionalFiniteInteger(input.generation, "generation", 0, 0, Number.MAX_SAFE_INTEGER),
      () => {
        pluginEventLogCursor.disposeOwner(sessionId);
      },
    );
  });
  wrapIpcHandler("agent:session-surface-list", async (_e, args?: unknown) => {
    const input = args === undefined || args === null ? {} : recordValue(args, "session surface list payload");
    return multiSurfaceSessions.snapshot(input.sessionId === undefined ? undefined : requiredString(input.sessionId, "sessionId"));
  });

  wrapIpcHandler("progress:list", async () => progressSnapshot());
  wrapIpcHandler("progress:cancel", async (_e, args: unknown) => cancelProgress(String((args as { runId?: unknown })?.runId ?? "")));
  wrapIpcHandler("progress:retry", async (_e, args: unknown) => retryProgress(String((args as { runId?: unknown })?.runId ?? "")));

  wrapIpcHandler("agent:plugin-list", async () => {
    if (isSlotDisabled()) return [];
    await ensureAgentHost();
    return agentHost.listPlugins();
  });
  wrapIpcHandler("agent:plugin-inventory", async () => {
    if (isSlotDisabled()) return [];
    await ensureAgentHost();
    return agentHost.pluginInventory();
  });
  wrapIpcHandler("agent:tools-list", async () => {
    if (isSlotDisabled()) return [];
    await ensureAgentHost();

    const appPrefix = /^(app_|calendar_|team_|buddy_|email_|mcp_)/;
    const tools = agentHost.listTools();
    return tools.map((tool) => {
      const name = tool.name;
      const isAppOrigin = appPrefix.test(name);
      return {
        name,
        label: tool.label,
        description: tool.description,
        source: isAppOrigin ? "app" : "pi",
        ninsorAgentPackageHint: isAppOrigin ? null : name,
      };
    });
  });
  wrapIpcHandler("agent:plugin-snapshot", async () => {
    if (isSlotDisabled()) return null;
    await ensureAgentHost();
    return agentHost.pluginSnapshot();
  });
  wrapIpcHandler("agent:plugin-readiness", async () => {
    if (isSlotDisabled()) return null;
    await ensureAgentHost();
    return agentHost.pluginReadiness();
  });
  wrapIpcHandler("agent:plugin-events", async () => {
    if (isSlotDisabled()) return [];
    await ensureAgentHost();
    return agentHost.pluginEvents();
  });
  wrapIpcHandler("agent:transaction-receipt", async (_e, args: unknown) => {
    const input = recordValue(args, "transaction-receipt payload");
    const transactionId = requiredString(input.transactionId, "transactionId");
    const surface = requiredString(input.surface, "surface");
    const details = input.details === undefined ? undefined : recordValue(input.details, "details");
    return agentHost.reportActivePluginTransaction(transactionId, surface, details);
  });
  wrapIpcHandler("agent:transaction-list", async () => {
    await ensureAgentHost();
    return agentHost.listActivePluginTransactions();
  });
  wrapIpcHandler("agent:event-log", async (_e, args?: unknown) => {
    if (isSlotDisabled()) return [];
    const query = parseAgentEventLogQuery(args);
    return agentHost.pluginEvents(query ?? {});
  });
  wrapIpcHandler("agent:document-restore", async (_e, args: unknown) => {
    const input = recordValue(args, "document restore payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const session = agentHost.getSession();
    if (!session || session.sessionId !== sessionId) return { ok: false, code: "disposed", message: `session ${sessionId} is unavailable` };
    return { ok: false, code: "unsupported", message: "complete source document restoration is not available for this session" };
  });
  wrapIpcHandler("agent:event-log-surface-attach", async (_e, args: unknown) => {
    const input = recordValue(args, "event log surface attach payload");
    return pluginEventLogCursor.attachSurface(requiredString(input.sessionId, "sessionId"), requiredString(input.surfaceId, "surfaceId"));
  });
  wrapIpcHandler("agent:event-log-surface-detach", async (_e, args: unknown) => {
    const input = recordValue(args, "event log surface detach payload");
    return pluginEventLogCursor.detachSurface(requiredString(input.sessionId, "sessionId"), requiredString(input.surfaceId, "surfaceId"));
  });
  wrapIpcHandler("agent:event-log-replay", async (_e, args?: unknown) => {
    const input = args === undefined || args === null ? {} : recordValue(args, "event-log-replay payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const limit = input.limit === undefined ? 2000 : optionalFiniteInteger(input.limit, "limit", 2000, 1, 2000);
    if (typeof input.surfaceId === "string" && input.surfaceId.trim()) {
      const surfaceId = input.surfaceId.trim();
      const alreadyAttached = pluginEventLogCursor.snapshot(sessionId).some((s) => surfaceId in s.cursors);
      if (!alreadyAttached) {
        const attached = pluginEventLogCursor.attachSurface(sessionId, surfaceId);
        if (!attached.ok) return attached;
      }
      return pluginEventLogCursor.readSince(
        sessionId,
        surfaceId,
        input.sinceEventId === undefined ? undefined : requiredString(input.sinceEventId, "sinceEventId"),
        limit,
      );
    }
    const fromSequence =
      input.fromSequence === undefined
        ? 0
        : optionalFiniteInteger(input.fromSequence, "fromSequence", 0, 0, Number.MAX_SAFE_INTEGER);
    const replayFn = (agentHost as unknown as {
      replayPluginEvents?: (q?: { sessionId?: string; sinceSequence?: number; limit?: number }) => Promise<unknown[]>;
    }).replayPluginEvents;
    const entries = replayFn
      ? await replayFn({ sessionId, sinceSequence: fromSequence, limit })
      : await agentHost.pluginEvents({ sessionId, sinceSequence: fromSequence, limit });
    return {
      sessionId,
      fromSequence,
      count: Array.isArray(entries) ? entries.length : 0,
      entries: Array.isArray(entries) ? entries : [],
    };
  });
  wrapIpcHandler("agent:plugin-enable", async (_e, args: { id: string; enabled: boolean }) => {
    const input = recordValue(args, "plugin-enable payload");
    return agentHost.setPluginEnabled(requiredString(input.id, "plugin id"), requiredBoolean(input.enabled, "enabled"));
  });
  wrapIpcHandler("agent:plugin-reload", async (_e, args: { id: string }) => {
    return agentHost.reloadPlugin(requiredString(recordValue(args, "plugin-reload payload").id, "plugin id"));
  });
  wrapIpcHandler("agent:extensions-reload", async () => agentHost.reloadNinsorExtensions());

  const confirmExtensionPolicy = async (allowlist: string[], denylist: string[]) => {
    await confirmDangerousAction({
      window: deps.getWindow(),
      title: "Modify Extension Policy",
      message: "The application requests to modify extension (plugin) installation policy",
      detail: `Allowlist: ${allowlist.length} items / Denylist: ${denylist.length} items. Expanding the allowlist permits code from those sources to execute on this machine.`,
      confirmLabel: "Allow Change",
    });
  };
  wrapIpcHandler("agent:extension-policy-reload", async (_e, args: unknown) => {
    const input = recordValue(args, "extension policy payload");
    const allowlist = Array.isArray(input.allowlistPackageNames) ? input.allowlistPackageNames : [];
    const denylist = Array.isArray(input.denylistPackageNames) ? input.denylistPackageNames : [];
    await confirmExtensionPolicy(
      allowlist.filter((entry): entry is string => typeof entry === "string"),
      denylist.filter((entry): entry is string => typeof entry === "string"),
    );
    return agentHost.updateExtensionPolicy({ allowlistPackageNames: allowlist, denylistPackageNames: denylist });
  });
  wrapIpcHandler("agent:extension-policy-get", async () => readExtensionPolicyConfig());
  wrapIpcHandler("agent:extension-policy-save", async (_e, args: unknown) => {
    const input = recordValue(args, "extension policy save payload");
    const nextAllowlist = Array.isArray(input.allowlistPackageNames)
      ? input.allowlistPackageNames.filter((entry): entry is string => typeof entry === "string")
      : [];
    const nextDenylist = Array.isArray(input.denylistPackageNames)
      ? input.denylistPackageNames.filter((entry): entry is string => typeof entry === "string")
      : [];
    await confirmExtensionPolicy(nextAllowlist, nextDenylist);
    const config = await writeExtensionPolicyConfig({
      allowlistPackageNames: nextAllowlist,
      denylistPackageNames: nextDenylist,
    });
    return agentHost.updateExtensionPolicy(config);
  });
  wrapIpcHandler("agent:plugin-config", async (_e, args: { id: string; config: unknown }) => {
    const input = recordValue(args, "plugin-config payload");
    return agentHost.updatePluginConfig(requiredString(input.id, "plugin id"), input.config);
  });
  wrapIpcHandler("agent:plugin-state-get", async () => agentHost.getStoredPluginState());
  wrapIpcHandler("agent:plugin-state-reset", async (_e, args: { id: string }) => {
    return agentHost.resetPluginState(requiredString(recordValue(args, "plugin-state-reset payload").id, "plugin id"));
  });
  wrapIpcHandler("agent:renderer-plugin-entries", async () => {
    if (isSlotDisabled()) return [];
    const cached = rendererPluginEntriesCache.get("entries");
    if (cached) return cached;
    return rendererPluginEntriesThrottler.queue(async () => {
      const again = rendererPluginEntriesCache.get("entries");
      if (again) return again;
      await ensureAgentHost();
      const entries = await agentHost.listRendererPluginEntries();
      rendererPluginEntriesCache.set("entries", entries);
      return entries;
    });
  });
  wrapIpcHandler("agent:renderer-plugin-boot", async () => {
    if (isSlotDisabled()) return { rev: "disabled", entries: [] };
    await ensureAgentHost();
    return agentHost.rendererPluginBootGraph();
  });
  wrapIpcHandler("agent:renderer-plugin-module", async (_e, args: unknown) => {
    await ensureAgentHost();
    return agentHost.resolveRendererPluginModule(requiredString(recordValue(args, "renderer plugin module payload").moduleKey, "moduleKey"));
  });
  wrapIpcHandler("agent:remote-contributions", async () => {
    if (isSlotDisabled()) return [];
    await ensureAgentHost();
    return agentHost.listProfileRemoteContributions();
  });
  wrapIpcHandler("plugins_list", async () => {
     
    const { listPlugins } = await import("../../../../platform/agent/node/resources/marketplace");
    return { plugins: await listPlugins(agentHost.getCwd()) };
  });
  wrapIpcHandler("plugins_action", async (_e, args: unknown) => {
    const input = recordValue(args, "plugins action payload");
    const action = recordValue(input.action, "action");
    const pluginName = requiredString(action.pluginName, "pluginName");
    if (action.type === "enable" || action.type === "disable") {
      const { setPluginEnabled } = await import("../../../../platform/agent/node/resources/marketplace");
      await setPluginEnabled(pluginName, action.type === "enable");
      const res = await agentHost.setPluginEnabled(pluginName, action.type === "enable");
      await agentHost.reloadNinsorExtensions().catch(() => undefined);
      await agentHost.reloadMcp().catch(() => undefined);
      return res;
    }
    if (action.type === "uninstall") {
      const { listPlugins } = await import("../../../../platform/agent/node/resources/marketplace");
      const matched = (await listPlugins(agentHost.getCwd())).find((p) => p.name === pluginName || p.id === pluginName);
      if (matched) {
        const { removeManagedPackage } = await import("../../../../platform/agent/node/resources/marketplaceManaged");
        await removeManagedPackage(matched.root).catch(async () => {
          const { rm } = await import("node:fs/promises");
          await rm(matched.root, { recursive: true, force: true });
        });
      }
      await agentHost.reloadNinsorExtensions().catch(() => undefined);
      await agentHost.reloadMcp().catch(() => undefined);
      return { ok: true };
    }
    if (action.type === "reload") return agentHost.reloadPlugin(pluginName);
    throw new Error(`unsupported plugin action: ${action.type ?? "unknown"}`);
  });

  wrapIpcHandler("extension:needs-review-state", async () => {
    return summarizeNeedsReviewState(getNeedsReviewGate().snapshot());
  });
  wrapIpcHandler("extension:approve-needs-review", async (_e, args: unknown) => {
    const input = recordValue(args, "needs-review approve payload");
    const id = requiredString(input.id, "id");
    const gate = getNeedsReviewGate();
    if (gate.gate({ id }) !== "pending") {

      return { ok: true, id, state: gate.gate({ id }), summary: summarizeNeedsReviewState(gate.snapshot()) };
    }
    gate.approve(id);
    await agentHost.reloadNinsorExtensions();
    return { ok: true, id, state: "allow", summary: summarizeNeedsReviewState(gate.snapshot()) };
  });
  wrapIpcHandler("extension:reject-needs-review", async (_e, args: unknown) => {
    const input = recordValue(args, "needs-review reject payload");
    const id = requiredString(input.id, "id");
    const gate = getNeedsReviewGate();
    if (gate.gate({ id }) !== "pending") {
      return { ok: true, id, state: gate.gate({ id }), summary: summarizeNeedsReviewState(gate.snapshot()) };
    }
    gate.reject(id);
    await agentHost.reloadNinsorExtensions();
    return { ok: true, id, state: "deny", summary: summarizeNeedsReviewState(gate.snapshot()) };
  });
}
