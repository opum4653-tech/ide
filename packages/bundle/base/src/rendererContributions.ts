/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@ninide/cordis";
import type { RendererContributionRegistry, RendererPlugin } from "@ninide/renderer-host";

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
    label: "跨组织交付",
    description: "项目维度查看 Federated Room Grant、Pending 任务和审计事件。",
    projectTab: "cross-org-deliveries",
    order: 510,
    modes: ["organization", "network"],
    capabilityIds: ["federated-room-grant", "network-deliveries"],
    requiredTrust: "known_peer",
  });

export const rendererProjectWorkflowBlackboardPlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-project-workflow-blackboard", "project", {
    label: "工作流黑板",
    description: "项目内多 Buddy 工作流拓扑、依赖边、Provider ≠ Verifier 高亮。",
    projectTab: "workflow-blackboard",
    order: 520,
    modes: ["personal", "organization"],
    capabilityIds: ["workflow:read"],
    requiredTrust: "local",
  });

export const rendererMessageDelegateToBuddyPlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-message-delegate-to-buddy", "message", {
    label: "委托给 Buddy",
    description: "把当前消息作为 TaskEnvelope 委托给其他 Buddy，保留稳定 ID + 摘要，不复制完整 prompt。",
    order: 600,
    modes: ["personal", "organization", "network"],
    capabilityIds: ["task:propose", "buddy:delegate"],
    requiredTrust: "org",
  });

export const rendererSettingsCollaborationPlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-settings-collaboration", "settings", {
    label: "协作与多智能体",
    description: "查看 effectivePolicy、组织成员、Federated Room Grant 与跨组织信任根。",
    section: "collaboration",
    order: 700,
    modes: ["personal", "organization", "network"],
    capabilityIds: ["policy:read", "buddy:identity:read", "federated-room-grant:read"],
    requiredTrust: "local",
  });

export const rendererCommandBuddyProposePlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-command-buddy-propose", "command", {
    label: "/buddy-propose",
    description: "通过统一协作合同提出一个 personal / organization / network 任务。",
    command: "buddy-propose",
    insertText: "/buddy-propose ",
    placeholder: "输入目标 / 能力 / 模式",
    order: 800,
    modes: ["personal", "organization", "network"],
    capabilityIds: ["task:propose"],
    requiredTrust: "local",
  });

export const rendererCommandFederatedGrantPlugin: RendererPlugin & { id: string } =
  contributionPlugin("ninide-command-federated-grant", "command", {
    label: "/federated-grant",
    description: "颁发 / 撤销 Federated Room Grant，仅 known_peer，公网 Relay 仍 not_configured。",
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
