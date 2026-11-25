import type { PluginEntryOptions, PluginProfile } from "@ninide/plugin-host";

export {
  ninIDECapabilityPlugins,
  ninIDECapabilityPluginIndex,
} from "./capability-plugins";
export {
  ninIDERendererPluginIndex,
  rendererComposerPlugin,
  rendererSidebarPlugin,
} from "./renderer-plugins";
export {
  ninIDEAssistantContributionPluginIndex,
  rendererAssistantCrossOrgDeliveriesPlugin,
  rendererAssistantResearchBuddyPlugin,
  rendererAssistantTeamWorkflowPlugin,
} from "./renderer-assistant-contributions";
export {
  ninIDERendererContributionPluginIndex,
  rendererProjectCrossOrgDeliveriesPlugin,
  rendererProjectWorkflowBlackboardPlugin,
  rendererMessageDelegateToBuddyPlugin,
  rendererSettingsCollaborationPlugin,
  rendererCommandBuddyProposePlugin,
  rendererCommandFederatedGrantPlugin,
} from "./renderer-contributions";
export { ninIDEDeepSeekRendererEntries } from "./renderer";

import type { RendererPluginProfile } from "@ninide/renderer-host";

export const ninIDEBaseEntries: readonly PluginEntryOptions[] = [
  { id: "ninide-core", name: "ninide:core" },
];

 
export const ninIDECapabilityEntries: readonly PluginEntryOptions[] = [
  { id: "ninide-session", name: "ninide-session" },
  { id: "ninide-authorization", name: "ninide-authorization", inject: ["agentHost"] },
  { id: "ninide-mcp-client", name: "ninide-mcp-client", inject: ["ninide-authorization", "agentHost", "mcpResources", "pi"] },
  { id: "ninide-email", name: "ninide-email", inject: ["ninide-mcp-client", "agentHost", "pi"] },
  { id: "ninide-permission", name: "ninide-permission" },
   
   
   
  { id: "ninide-memory", name: "ninide-memory" },
   
   
  { id: "ninide-calendar", name: "ninide-calendar" },
  { id: "ninide-fs-local", name: "ninide-fs-local" },
  { id: "ninide-team", name: "ninide-team" },
  { id: "ninide-collaboration", name: "ninide-collaboration", inject: ["agentHost", "collaborationRuntimeBridge"] },
];

export const ninIDEPluginApiVersion = "1" as const;

export const ninIDERendererEntries: RendererPluginProfile["entries"] = [
  { id: "ninide-renderer-sidebar", name: "ninide-renderer-sidebar" },
  { id: "ninide-renderer-composer", name: "ninide-renderer-composer" },
  { id: "ninide-assistant-cross-org-deliveries", name: "ninide-assistant-cross-org-deliveries" },
  { id: "ninide-assistant-research-buddy", name: "ninide-assistant-research-buddy" },
  { id: "ninide-assistant-team-workflow", name: "ninide-assistant-team-workflow" },
  { id: "ninide-project-cross-org-deliveries", name: "ninide-project-cross-org-deliveries" },
  { id: "ninide-project-workflow-blackboard", name: "ninide-project-workflow-blackboard" },
  { id: "ninide-message-delegate-to-buddy", name: "ninide-message-delegate-to-buddy" },
  { id: "ninide-settings-collaboration", name: "ninide-settings-collaboration" },
  { id: "ninide-command-buddy-propose", name: "ninide-command-buddy-propose" },
  { id: "ninide-command-federated-grant", name: "ninide-command-federated-grant" },
];

export function createNinIDERendererProfile(
  entries: RendererPluginProfile["entries"] = ninIDERendererEntries,
  patches: NonNullable<RendererPluginProfile["patches"]> = [],
): RendererPluginProfile {
  return { entries: [...entries], patches };
}

export function createNinIDEProfile(
  entries: readonly PluginEntryOptions[] = [...ninIDEBaseEntries, ...ninIDECapabilityEntries],
  patches: readonly import("@ninide/plugin-host").PluginPatch[][] = [],
): PluginProfile {
  return { entries: [...entries], patches };
}

 
export function createNinIDECoreProfile(): PluginProfile {
  return { entries: [...ninIDEBaseEntries], patches: [] };
}
