/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BuddyCapability } from "@ninide/collaboration-protocol";

export interface McpExporterCapability {
   
  id: string;
   
  description: string;
   
  inputSchema: Record<string, unknown>;

  invoke: (args: Record<string, unknown>) => Promise<unknown> | unknown;

  requiredTrust?: "local" | "org" | "known_peer" | "public";
  requiredApproval?: "never" | "before_external_commit" | "always";
  allowedDataScopes?: string[];
  forbiddenDataScopes?: string[];
  allowedActions?: string[];
  forbiddenActions?: string[];
}

export interface McpExporter {
   
  packageId: string;
   
  label: string;
   
  capabilities: readonly McpExporterCapability[];
}

export interface McpExporterRegistry {
  register(exporter: McpExporter): () => void;
  list(): readonly McpExporter[];
   
  totalCapabilityCount(): number;
}

export function createMcpExporterRegistry(): McpExporterRegistry {
  const exporters = new Map<string, McpExporter>();
  return {
    register(exporter) {
      exporters.set(exporter.packageId, exporter);
      return () => {
        exporters.delete(exporter.packageId);
      };
    },
    list() {
      return Array.from(exporters.values());
    },
    totalCapabilityCount() {
      let total = 0;
      for (const exporter of exporters.values()) total += exporter.capabilities.length;
      return total;
    },
  };
}

export function exportersToBuddyCapabilities(
  exporters: readonly McpExporter[],
): BuddyCapability[] {
  const out: BuddyCapability[] = [];
  for (const exporter of exporters) {
    for (const cap of exporter.capabilities) {
      out.push({
        id: cap.id,
        providerId: exporter.packageId,
        description: cap.description,
        inputSchema: cap.inputSchema,
        outputSchema: {},
        procedure: [],
        allowedDataScopes: cap.allowedDataScopes ?? [],
        forbiddenDataScopes: cap.forbiddenDataScopes ?? ["private:*", "credential:*", "secret:*"],
        allowedActions: cap.allowedActions ?? [],
        forbiddenActions: cap.forbiddenActions ?? ["external:commit"],
        acceptanceTests: [],
        requiredApproval: cap.requiredApproval ?? "before_external_commit",
        allowDelegation: false,
        maxDelegationDepth: 0,
        visibility: cap.requiredTrust === "public" || cap.requiredTrust === "known_peer" ? "directory" : "private",
      });
    }
  }
  return out;
}

export function exportersToInvocationTable(
  exporters: readonly McpExporter[],
): Record<string, McpExporterCapability> {
  const out: Record<string, McpExporterCapability> = {};
  for (const exporter of exporters) {
    for (const cap of exporter.capabilities) {
      out[cap.id] = cap;
    }
  }
  return out;
}

export const calendarMcpExporter: McpExporter = {
  packageId: "ninide-calendar",
  label: "NinIDE Calendar (read + write-after-approval)",
  capabilities: [
    {
      id: "calendar:list",
      description: "列出指定时间窗口内的本地日程条目。",
      inputSchema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } },
      invoke: async () => ({ items: [], note: "wire to ninide-calendar runtime in production" }),
      requiredTrust: "local",
      requiredApproval: "never",
      allowedDataScopes: ["room:personal-room"],
      forbiddenDataScopes: ["private:*", "credential:*", "secret:*"],
      allowedActions: ["read:room"],
      forbiddenActions: ["write:room", "external:commit"],
    },
    {
      id: "calendar:create",
      description: "创建一个新日程条目；先创建 SideEffectIntent 等用户确认后再 commit。",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string" },
          start: { type: "string" },
          end: { type: "string" },
          roomId: { type: "string" },
        },
        required: ["title", "start", "end"],
      },
      invoke: async () => ({ intentId: "stub", status: "pending", note: "wire to ninide-calendar runtime in production" }),
      requiredTrust: "local",
      requiredApproval: "before_external_commit",
      allowedDataScopes: ["room:personal-room"],
      forbiddenDataScopes: ["private:*", "credential:*", "secret:*"],
      allowedActions: ["write:room"],
      forbiddenActions: ["external:commit"],
    },
  ],
};

export const capabilityMcpExportersRegistry: McpExporterRegistry = createMcpExporterRegistry();

export const builtInMcpExporters: readonly McpExporter[] = [
  calendarMcpExporter,
];
