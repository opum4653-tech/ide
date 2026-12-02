/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@ninide/cordis";
import type { RendererContributionRegistry, RendererPlugin } from "@ninide/renderer-host";

interface AssistantContributionRegistry extends RendererContributionRegistry {
  register(value: {
    kind: "assistant";
    id: string;
    payload: {
      label: string;
      description: string;
      route: `助理·${string}`;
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
    route: `助理·${string}`;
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
    label: "跨组织交付",
    description: "查看跨组织 Pending 任务、已颁发 Federated Room Grant 和双向交付状态。",
    route: "助理·跨组织交付",
    order: 410,
    modes: ["organization", "network"],
    capabilityIds: ["federated-room-grant", "network-deliveries"],
    requiredTrust: "known_peer",
  });

export const rendererAssistantResearchBuddyPlugin: RendererPlugin & { id: string } =
  assistantContributionPlugin("ninide-assistant-research-buddy", {
    label: "研究 Buddy",
    description: "汇总本地记忆 + 已知 Peer 公开能力，长跑研究任务；交付物走 Artifact/Evidence 链。",
    route: "助理·研究 Buddy",
    order: 420,
    modes: ["personal", "organization", "network"],
    capabilityIds: ["research:brief", "web-search"],
    requiredTrust: "org",
  });

export const rendererAssistantTeamWorkflowPlugin: RendererPlugin & { id: string } =
  assistantContributionPlugin("ninide-assistant-team-workflow", {
    label: "团队工作流编排",
    description: "为项目编排多 Buddy 工作流，强制 Provider ≠ Verifier 与证据验收。",
    route: "助理·团队工作流编排",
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
