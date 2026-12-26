/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { openExternalUrlViaBridge } from "../../agentSlot/workerBridge";

import { authorizeMcpServer } from "../../mcp/mcpAuthorization";
import { projectMcpCapabilityGovernance } from "../../mcp/mcpCapabilityGovernance";
import * as ninsorAgentResources from "../ninsorAgent/ninsorAgentResources";
import { getAgentRuntimeConfig } from "../../../../platform/agent/node/host/core/agentRuntimeConfig";
import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";

export async function reloadMcp(state: AgentHostState): Promise<void> {
  const service = state.context?.get("mcpClient") as { reload?: () => Promise<void> } | undefined;
  await service?.reload?.();
}

export async function runMcpAuthorization(
  state: AgentHostState,
  serverName: string,
  signal?: AbortSignal,
): Promise<{ status: "authenticated" } | { status: "setup_required" | "cancelled" | "failed"; error: string }> {
  const config = await ninsorAgentResources.mcpConfigRead(state.cwd);
  const server = config.mcpServers?.[serverName];
  if (!server) return { status: "failed", error: `MCP server not found: ${serverName}` };
  if (await ninsorAgentResources.mcpAuthCredential(serverName, state.cwd)) {
    await ninsorAgentResources.mcpAuthMark(serverName, "authenticated");
    await reloadMcp(state);
    return { status: "authenticated" };
  }
  const waitForAuth = getAgentRuntimeConfig().waitForMcpAuth;
  const result = await authorizeMcpServer(server, {
    openExternal: (url) => openExternalUrlViaBridge(url),
    ...(waitForAuth ? {} : { timeoutMs: 30_000 }),
    signal,
  });
  if (result.status !== "authenticated") {
    await ninsorAgentResources.mcpAuthMark(serverName, result.status === "cancelled" ? "pending" : "failed", result.error);
    return { status: result.status, error: result.error };
  }
  await ninsorAgentResources.mcpAuthStoreCredential(serverName, result);
  await reloadMcp(state);
  return { status: "authenticated" };
}

export async function authorizeMcp(
  state: AgentHostState,
  serverName: string,
  signal?: AbortSignal,
): Promise<{ status: "authenticated" } | { status: "setup_required" | "cancelled" | "failed"; error: string }> {
  const service = state.context?.get("mcpClient") as {
    authorize?: (name: string, signal?: AbortSignal) => Promise<{ status: "authenticated" } | { status: "setup_required" | "cancelled" | "failed"; error: string }>;
  } | undefined;
  if (!service?.authorize) return { status: "failed", error: "MCP client service is unavailable" };
  const waitForAuth = getAgentRuntimeConfig().waitForMcpAuth;
  if (waitForAuth) return service.authorize(serverName, signal);
  const timeoutSignal = AbortSignal.timeout(30_000);
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  return service.authorize(serverName, combined);
}

export function cancelMcpAuthorization(state: AgentHostState, serverName: string): boolean {
  const authorization = state.context?.get("authorization") as { cancel?: (key: string) => boolean } | undefined;
  return authorization?.cancel?.(`mcp/${serverName}`) ?? false;
}

export function mcpStatus(state: AgentHostState): Array<{ serverName: string; status: string; toolCount: number; emailProfile?: string; error?: string }> {
  const service = state.context?.get("mcpClient") as { list?: () => Array<{ serverName: string; status: string; toolCount: number; emailProfile?: string; error?: string }> } | undefined;
  return service?.list?.() ?? [];
}

export function mcpCapabilityGovernance(state: AgentHostState): Array<{
  serverName: string;
  toolName: string;
  providerId: string;
  roomId: string;
  dataScopes: string[];
  allowedActions: string[];
  approval: "before_external_commit";
  status: string;
}> {
  const service = state.context?.get("mcpClient") as {
    list?: () => Array<{ serverName: string; status: string }>;
    listToolNames?: (serverName: string) => string[];
  } | undefined;
  return projectMcpCapabilityGovernance(service?.list?.() ?? [], (serverName) => service?.listToolNames?.(serverName) ?? []);
}
