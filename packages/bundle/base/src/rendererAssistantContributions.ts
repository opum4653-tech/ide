/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@ninide/cordis";
import type { RendererContributionRegistry, RendererPlugin } from "@ninide/renderer-host";
import { localize } from "@ninide/nls";

interface AssistantContributionRegistry extends RendererContributionRegistry {
  register(value: {
    kind: "assistant";
    id: string;
    payload: {
      label: string;
      description: string;
      route: `Assistant·${string}`;
      order: number;
      modes?: Array<"personal" | "organization" | "network">;
      capabilityIds?: string[];
      requiredTrust?: "local" | "org" | "known_peer" | "public";
    };
  }): () => void;
}

function assistantContributionPlugin(
  id: string,
  payload: {
    label: string;
    description: string;
    route: `Assistant·${string}`;
    order: number;
    modes?: Array<"personal" | "organization" | "network">;
    capabilityIds?: string[];
    requiredTrust?: "local" | "org" | "known_peer" | "public";
  },
): RendererPlugin & { id: string } {
  return {
    id,
    name: id,
    inject: ["rendererContributions"],
    apply: (ctx: Context) => {
      const registry = ctx.get("rendererContributions") as AssistantContributionRegistry | undefined;
      if (!registry) throw new Error(`${id} requires rendererContributions registry`);
      return registry.register({ kind: "assistant", id, payload });
    },
  };
}

export const rendererAssistantCrossOrgDeliveriesPlugin: RendererPlugin & { id: string } =
  assistantContributionPlugin("ninide-assistant-cross-org-deliveries", {
    label: localize("assistant.contrib.crossOrg.label", "Cross-Org Deliveries"),
    description: localize("assistant.contrib.crossOrg.description", "Inspect cross-organization pending tasks, issued Federated Room Grants, and two-way delivery status."),
    route: "Assistant·Cross-Org Delivery",
    order: 410,
    modes: ["organization", "network"],
    capabilityIds: ["federated-room-grant", "network-deliveries"],
    requiredTrust: "known_peer",
  });

export const rendererAssistantResearchBuddyPlugin: RendererPlugin & { id: string } =
  assistantContributionPlugin("ninide-assistant-research-buddy", {
    label: localize("assistant.contrib.research.label", "Research Agent"),
    description: localize("assistant.contrib.research.description", "Combine local memory with known peer public capabilities for long-running research; artifacts follow the Evidence chain."),
    route: "Assistant·Research Agent",
    order: 420,
    modes: ["personal", "organization", "network"],
    capabilityIds: ["research:brief", "web-search"],
    requiredTrust: "org",
  });

export const rendererAssistantTeamWorkflowPlugin: RendererPlugin & { id: string } =
  assistantContributionPlugin("ninide-assistant-team-workflow", {
    label: localize("assistant.contrib.teamWorkflow.label", "Team Workflow"),
    description: localize("assistant.contrib.teamWorkflow.description", "Orchestrate multi-agent workflows for projects with Provider != Verifier enforcement and evidence verification."),
    route: "Assistant·Team Workflow",
    order: 430,
    modes: ["organization"],
    capabilityIds: ["workflow:propose", "workflow:execute"],
    requiredTrust: "org",
  });

export const ninIDEAssistantContributionPluginIndex: ReadonlyMap<string, RendererPlugin> = new Map([
  [rendererAssistantCrossOrgDeliveriesPlugin.name!, rendererAssistantCrossOrgDeliveriesPlugin],
  [rendererAssistantResearchBuddyPlugin.name!, rendererAssistantResearchBuddyPlugin],
  [rendererAssistantTeamWorkflowPlugin.name!, rendererAssistantTeamWorkflowPlugin],
]);
