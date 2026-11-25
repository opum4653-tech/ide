 

















import { shell } from "electron";

import { authorizeMcpServer } from "../../mcp-authorization";
import { projectMcpCapabilityGovernance } from "../../mcp-capability-governance";
import * as piResources from "../pi-resources";
import { type AgentHostState } from "./_state-shape";

export async function reloadMcp(state: AgentHostState): Promise<void> {
  const service = state.context?.get("mcpClient") as { reload?: () => Promise<void> } | undefined;
  await service?.reload?.();
}

export async function runMcpAuthorization(
  state: AgentHostState,
  serverName: string,
  signal?: AbortSignal,
): Promise<{ status: "authenticated" } | { status: "setup_required" | "cancelled" | "failed"; error: string }> {
  const config = await piResources.mcpConfigRead(state.cwd);
  const server = config.mcpServers?.[serverName];
  if (!server) return { status: "failed", error: `MCP server not found: ${serverName}` };
  if (await piResources.mcpAuthCredential(serverName, state.cwd)) {
    await piResources.mcpAuthMark(serverName, "authenticated");
    await reloadMcp(state);
    return { status: "authenticated" };
  }
  const result = await authorizeMcpServer(server, { openExternal: (url) => shell.openExternal(url), signal });
  if (result.status !== "authenticated") {
    await piResources.mcpAuthMark(serverName, result.status === "cancelled" ? "pending" : "failed", result.error);
    return { status: result.status, error: result.error };
  }
  await piResources.mcpAuthStoreCredential(serverName, result);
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
  return service.authorize(serverName, signal);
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
