/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@ninide/cordis";
import type { RendererContributionRegistry, RendererPlugin } from "@ninide/renderer-host";
import { localize } from "@ninide/nls";

type ContributionKind = "project" | "message" | "settings" | "command";

function contributionPlugin(
  id: string,
  kind: ContributionKind,
  payload: Record<string, unknown>,
): RendererPlugin & { id: string } {
  return {
    id,
    name: id,
    inject: ["rendererContributions"],
    apply: (ctx: Context) => {
      const registry = ctx.get("rendererContributions") as
        | (RendererContributionRegistry & {
            register: (value: { kind: ContributionKind; id: string; payload: Record<string, unknown> }) => () => void;
          })
        | undefined;
      if (!registry) throw new Error(`${id} requires rendererContributions registry`);
      return registry.register({ kind, id, payload });
    },
  };
}

export const rendererProjectCrossOrgDeliveriesPlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-project-cross-org-deliveries", "project", {
    label: localize("contrib.project.crossOrg.label", "Cross-Org Deliveries"),
    description: localize("contrib.project.crossOrg.description", "Inspect Federated Room Grants, pending tasks, and audit events per project."),
    projectTab: "cross-org-deliveries",
    order: 510,
    modes: ["organization", "network"],
    capabilityIds: ["federated-room-grant", "network-deliveries"],
    requiredTrust: "known_peer",
  });

export const rendererProjectWorkflowBlackboardPlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-project-workflow-blackboard", "project", {
    label: localize("contrib.project.blackboard.label", "Workflow Blackboard"),
    description: localize("contrib.project.blackboard.description", "Visualize multi-agent workflow topology, dependency edges, and Provider != Verifier checks."),
    projectTab: "workflow-blackboard",
    order: 520,
    modes: ["personal", "organization"],
    capabilityIds: ["workflow:read"],
    requiredTrust: "local",
  });

export const rendererMessageDelegateToBuddyPlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-message-delegate-to-buddy", "message", {
    label: localize("contrib.message.delegate.label", "Delegate to Agent"),
    description: localize("contrib.message.delegate.description", "Delegate this message as a TaskEnvelope preserving stable ID and summary without copying full prompt."),
    order: 600,
    modes: ["personal", "organization", "network"],
    capabilityIds: ["task:propose", "buddy:delegate"],
    requiredTrust: "org",
  });

export const rendererSettingsCollaborationPlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-settings-collaboration", "settings", {
    label: localize("contrib.settings.collaboration.label", "Collaboration & Agents"),
    description: localize("contrib.settings.collaboration.description", "View effectivePolicy, organization members, Federated Room Grants, and cross-org trust roots."),
    section: "collaboration",
    order: 700,
    modes: ["personal", "organization", "network"],
    capabilityIds: ["policy:read", "buddy:identity:read", "federated-room-grant:read"],
    requiredTrust: "local",
  });

export const rendererCommandBuddyProposePlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-command-buddy-propose", "command", {
    label: "/buddy-propose",
    description: localize("contrib.command.buddyPropose.description", "Propose a personal / organization / network collaboration task."),
    command: "buddy-propose",
    insertText: "/buddy-propose ",
    placeholder: localize("contrib.command.buddyPropose.placeholder", "Enter goal / capability / mode"),
    order: 800,
    modes: ["personal", "organization", "network"],
    capabilityIds: ["task:propose"],
    requiredTrust: "local",
  });

export const rendererCommandFederatedGrantPlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-command-federated-grant", "command", {
    label: "/federated-grant",
    description: localize("contrib.command.federatedGrant.description", "Issue or revoke a Federated Room Grant (known_peer only; public relay not configured)."),
    command: "federated-grant",
    insertText: "/federated-grant ",
    placeholder: "projectId · roomId · principalId · expiresAt",
    order: 810,
    modes: ["organization", "network"],
    capabilityIds: ["federated-room-grant"],
    requiredTrust: "known_peer",
  });

export const ninIDERendererContributionPluginIndex: ReadonlyMap<string, RendererPlugin> = new Map([
  [rendererProjectCrossOrgDeliveriesPlugin.name!, rendererProjectCrossOrgDeliveriesPlugin],
  [rendererProjectWorkflowBlackboardPlugin.name!, rendererProjectWorkflowBlackboardPlugin],
  [rendererMessageDelegateToBuddyPlugin.name!, rendererMessageDelegateToBuddyPlugin],
  [rendererSettingsCollaborationPlugin.name!, rendererSettingsCollaborationPlugin],
  [rendererCommandBuddyProposePlugin.name!, rendererCommandBuddyProposePlugin],
  [rendererCommandFederatedGrantPlugin.name!, rendererCommandFederatedGrantPlugin],
]);
