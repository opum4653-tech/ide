/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { PluginEntryOptions, PluginProfile } from "@app/plugin-host";

export {
  appCapabilityPlugins,
  appCapabilityPluginIndex,
} from "./capabilityPlugins";
export {
  appRendererPluginIndex,
  rendererComposerPlugin,
  rendererSidebarPlugin,
} from "./rendererPlugins";
export {
  appAssistantContributionPluginIndex,
  rendererAssistantCrossOrgDeliveriesPlugin,
  rendererAssistantResearchBuddyPlugin,
  rendererAssistantTeamWorkflowPlugin,
} from "./rendererAssistantContributions";
export {
  appRendererContributionPluginIndex,
  rendererProjectCrossOrgDeliveriesPlugin,
  rendererProjectWorkflowBlackboardPlugin,
  rendererMessageDelegateToBuddyPlugin,
  rendererSettingsCollaborationPlugin,
  rendererCommandBuddyProposePlugin,
  rendererCommandFederatedGrantPlugin,
} from "./rendererContributions";
export { appDeepSeekRendererEntries } from "./renderer";

import type { RendererPluginProfile } from "@app/renderer-host";

export const appBaseEntries: readonly PluginEntryOptions[] = [
  { id: "app-core", name: "app:core" },
];

export const appCapabilityEntries: readonly PluginEntryOptions[] = [
  { id: "app-session", name: "app-session" },
  { id: "app-authorization", name: "app-authorization", inject: ["agentHost"] },
  { id: "app-mcp-client", name: "app-mcp-client", inject: ["app-authorization", "agentHost", "mcpResources", "pi"] },
  { id: "app-email", name: "app-email", inject: ["app-mcp-client", "agentHost", "pi"] },
  { id: "app-permission", name: "app-permission" },

  { id: "app-memory", name: "app-memory" },

  { id: "app-calendar", name: "app-calendar" },
  { id: "app-fs-local", name: "app-fs-local" },
  { id: "app-team", name: "app-team" },
  { id: "app-collaboration", name: "app-collaboration", inject: ["agentHost", "collaborationRuntimeBridge"] },
];

export const appPluginApiVersion = "1" as const;

export const appRendererEntries: RendererPluginProfile["entries"] = [
  { id: "app-renderer-sidebar", name: "app-renderer-sidebar" },
  { id: "app-renderer-composer", name: "app-renderer-composer" },
  { id: "app-assistant-cross-org-deliveries", name: "app-assistant-cross-org-deliveries" },
  { id: "app-assistant-research-buddy", name: "app-assistant-research-buddy" },
  { id: "app-assistant-team-workflow", name: "app-assistant-team-workflow" },
  { id: "app-project-cross-org-deliveries", name: "app-project-cross-org-deliveries" },
  { id: "app-project-workflow-blackboard", name: "app-project-workflow-blackboard" },
  { id: "app-message-delegate-to-buddy", name: "app-message-delegate-to-buddy" },
  { id: "app-settings-collaboration", name: "app-settings-collaboration" },
  { id: "app-command-buddy-propose", name: "app-command-buddy-propose" },
  { id: "app-command-federated-grant", name: "app-command-federated-grant" },
];

export function createAppRendererProfile(
  entries: RendererPluginProfile["entries"] = appRendererEntries,
  patches: NonNullable<RendererPluginProfile["patches"]> = [],
): RendererPluginProfile {
  return { entries: [...entries], patches };
}

export function createAppProfile(
  entries: readonly PluginEntryOptions[] = [...appBaseEntries, ...appCapabilityEntries],
  patches: readonly import("@app/plugin-host").PluginPatch[][] = [],
): PluginProfile {
  return { entries: [...entries], patches };
}

export function createAppCoreProfile(): PluginProfile {
  return { entries: [...appBaseEntries], patches: [] };
}
