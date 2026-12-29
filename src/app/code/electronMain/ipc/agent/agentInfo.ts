/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from "lru-cache";

import { Throttler } from "../../../../base/common/async.js";
import { slotManager } from "../../agent/slotManager";
import { recordValue } from "../validation";
import { wrapIpcHandler } from "../wrap";
import type { AgentHostIpcDeps } from "./agentHostDeps";

const providersCatalogThrottler = new Throttler();
const providersCatalogCache = new LRUCache<string, Record<string, unknown>>({
  max: 2,
  ttl: 5_000,
});

export function invalidateProviderCatalogCache(): void {
  providersCatalogCache.clear();
}

function isSlotDisabled(): boolean {
  return process.env.APP_AGENT_DISABLED === "1" || process.env.APP_STANDALONE === "1" || slotManager.getSnapshot().status === "disabled";
}

export function registerAgentInfoIpc(deps: AgentHostIpcDeps): void {
  const { agentHost, ensureAgentHost } = deps;

  wrapIpcHandler("agent:auth-status", async () => {
    if (isSlotDisabled()) return { ready: false, hasAuthFile: false, providers: [], reason: "Agent disabled" };
    await ensureAgentHost();
    return agentHost.authStatus();
  });
  wrapIpcHandler("agent:commands-list", async () => {
    if (isSlotDisabled()) return [];
    await ensureAgentHost();
    return agentHost.listCommands();
  });
  wrapIpcHandler("agent:providers-list", async () => {
    if (isSlotDisabled()) return [];
    const cached = providersCatalogCache.get("catalog");
    if (cached) return cached;
    return providersCatalogThrottler.queue(async () => {
      const again = providersCatalogCache.get("catalog");
      if (again) return again;
      await ensureAgentHost();
      const result = await agentHost.providerCatalog();
      providersCatalogCache.set("catalog", result as unknown as Record<string, unknown>);
      return result;
    });
  });
  wrapIpcHandler("agent:resource-inventory", async () => {
    if (isSlotDisabled()) return { skills: [], extensions: [], prompts: [] };
    await ensureAgentHost();
    return agentHost.resourceInventory();
  });
  wrapIpcHandler("internal_reload", async (_event, args?: { kind?: string }) => {
    if (args !== undefined) recordValue(args, "internal_reload payload");
    await ensureAgentHost();
    if (args?.kind === "skills" || args?.kind === "mcp_all" || args?.kind === "mcp_project") {
      await agentHost.reloadNinsorRuntime(`internal-reload:${args.kind}`);
    }
    return { ok: true, kind: args?.kind ?? "unknown" };
  });
}
