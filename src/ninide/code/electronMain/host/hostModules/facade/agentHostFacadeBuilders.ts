/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as piResources from "../../piResources";
import { serializeRemoteContribution } from "@ninide/plugin-host";
import { readPersistedSessionEntries } from "../sessionStore";
import { remoteServiceContext } from "../workbenchScope";
import { profileArtifactModuleUrl } from "../profile/resourcePaths";
import {
  reloadMcp as reloadMcpImpl,
  runMcpAuthorization as runMcpAuthorizationImpl,
  authorizeMcp as authorizeMcpImpl,
  cancelMcpAuthorization as cancelMcpAuthorizationImpl,
  mcpStatus as mcpStatusImpl,
  mcpCapabilityGovernance as mcpCapabilityGovernanceImpl,
} from "../mcpRuntime";
import { discoverRendererPluginManifest as discoverRendererPluginManifestImpl } from "../profile/rendererManifest";
import type { AgentHostState } from "../stateShape";

export function buildSessionFacade(state: AgentHostState) {
  return {
    getContext: () => state.context,
    listAgentPresets: (cwd?: string | null) => piResources.listAgentPresets(cwd ?? state.cwd),
    currentAgentPreset: () => state.presetSessionRuntime?.id ?? null,
    listTools: () => state.toolRegistry.list().map((tool) => ({
      name: tool.name,
      label: tool.label,
      description: tool.description,
    })),
    readSessionEntries: async (sessionId: string) => {
      const active = state.resolveSession?.(sessionId) ?? (state.session?.sessionId === sessionId ? state.session : null);
      if (active) return active.sessionManager.getEntries();
      return readPersistedSessionEntries(sessionId);
    },
  };
}

export function buildRemoteFacade(state: AgentHostState) {
  return {
    registerRemote: (contribution: unknown) =>
      state.remoteDispatcher.register(serializeRemoteContribution(contribution), remoteServiceContext()),
    unregisterRemote: (packageName: unknown) =>
      state.remoteDispatcher.unregister(packageName as string),
  };
}

export function buildMcpFacade(state: AgentHostState) {
  return {
    reloadMcp: () => reloadMcpImpl(state),
    runMcpAuthorization: (serverName: string, signal?: AbortSignal) =>
      runMcpAuthorizationImpl(state, serverName, signal),
    authorizeMcp: (serverName: string, signal?: AbortSignal) =>
      authorizeMcpImpl(state, serverName, signal),
    cancelMcpAuthorization: (serverName: string) =>
      cancelMcpAuthorizationImpl(state, serverName),
    mcpStatus: () => mcpStatusImpl(state),
    mcpCapabilityGovernance: () => mcpCapabilityGovernanceImpl(state),
  };
}

export function buildRendererManifestFacade(state: AgentHostState) {
  return {
    discoverRendererPluginManifest: async () =>
      discoverRendererPluginManifestImpl(state, profileArtifactModuleUrl),
  };
}

export type BindTenantFn = (tenantId?: string) => Promise<unknown> | unknown;

export function buildTenantFacade(_state: AgentHostState, bindCurrentSessionToTenant: BindTenantFn) {
  return {
    bindCurrentSessionToTenant: (tenantId?: string) => bindCurrentSessionToTenant(tenantId),
  };
}
