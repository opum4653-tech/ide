/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface CapabilityOwnership {
   
  capability: string;
   
  ninsorAgentPlugin: string;
   
  appPlugin: string;
   
  serviceKey: string;
   
  passthrough: boolean;
   
  pluginId: string;
   
  note?: string;
}

export const CAPABILITY_OWNERSHIP: readonly CapabilityOwnership[] = [
   
  {
    capability: "mcp",
    ninsorAgentPlugin: "pi-mcp-adapter",
    appPlugin: "app-mcp-client",
    serviceKey: "mcpClient",
    passthrough: true,
    pluginId: "app-mcp-client",
  },
  {
    capability: "permission",
    ninsorAgentPlugin: "pi-permission-system",
    appPlugin: "app-authorization",
    serviceKey: "permission",
    passthrough: true,

    pluginId: "@gotgenes/pi-permission-system",
  },
  {
    capability: "goal",
    ninsorAgentPlugin: "pi-goal",
    appPlugin: "app-team",
    serviceKey: "team",
    passthrough: true,
    pluginId: "pi-goal",
  },
  {
    capability: "plan",
    ninsorAgentPlugin: "pi-plan-mode",
    appPlugin: "pi-plan-mode",
    serviceKey: "plan",
    passthrough: true,
    pluginId: "pi-plan-mode",
  },
  {
    capability: "task",
    ninsorAgentPlugin: "@juicesharp/rpiv-todo",
    appPlugin: "app-task",
    serviceKey: "task",
    passthrough: true,
    pluginId: "app-task",
  },
  {
    capability: "session",
    ninsorAgentPlugin: "pi-session",
    appPlugin: "app-session",
    serviceKey: "sessions",
    passthrough: true,
    pluginId: "app-session",
  },
  {
    capability: "fs",
    ninsorAgentPlugin: "pi-fs",
    appPlugin: "app-fs-local",
    serviceKey: "fsLocal",
    passthrough: true,
    pluginId: "app-fs-local",
  },
  {
    capability: "lens",
    ninsorAgentPlugin: "pi-lens",
    appPlugin: "pi-lens",
    serviceKey: "lens",
    passthrough: true,
    pluginId: "pi-lens",
  },
  {
    capability: "simplify",
    ninsorAgentPlugin: "pi-simplify",
    appPlugin: "pi-simplify",
    serviceKey: "simplify",
    passthrough: true,
    pluginId: "pi-simplify",
  },
  {
    capability: "hashline",
    ninsorAgentPlugin: "pi-hashline-edit-pro",
    appPlugin: "pi-hashline-edit-pro",
    serviceKey: "hashline",
    passthrough: true,
    pluginId: "pi-hashline-edit-pro",
  },
  {
    capability: "worktree",
    ninsorAgentPlugin: "@dietrichgebert/ponytail",
    appPlugin: "@dietrichgebert/ponytail",
    serviceKey: "worktree",
    passthrough: true,
    pluginId: "@dietrichgebert/ponytail",
  },
  {
    capability: "automation",
    ninsorAgentPlugin: "pi-goal-list-loop-audit",
    appPlugin: "pi-goal-list-loop-audit",
    serviceKey: "automation",
    passthrough: true,
    pluginId: "pi-goal-list-loop-audit",
  },

  {
    capability: "team",
    ninsorAgentPlugin: "pi-goal",
    appPlugin: "app-team",
    serviceKey: "team",
     
    passthrough: false,
    pluginId: "app-team",
    note: "team stays Cordis-owned; subagent delegation is pi-subagents, goal sub-capability is pi-goal.",
  },
  {
    capability: "team-subagent",
    ninsorAgentPlugin: "pi-subagents",
    appPlugin: "pi-subagents",
    serviceKey: "",
    passthrough: true,
    pluginId: "pi-subagents",
    note: "No Cordis wrapper exists by design; fully owned by pi-subagents.",
  },
  {
    capability: "team-goal",
    ninsorAgentPlugin: "pi-goal",
    appPlugin: "pi-goal",
    serviceKey: "",
    passthrough: true,
    pluginId: "pi-goal",
    note: "Goal sub-capability owned by pi-goal which exposes its own goal_* tools.",
  },
  {
    capability: "web",
    ninsorAgentPlugin: "pi-web-access",
    appPlugin: "pi-web-access",
    serviceKey: "",
    passthrough: true,
    pluginId: "pi-web-access",
    note: "Canonical short name 'web'; the test suite exercises both 'web' and 'web-access' spellings.",
  },
];

export function ownershipForCapability(capability: string): CapabilityOwnership | undefined {
  return CAPABILITY_OWNERSHIP.find((entry) => entry.capability === capability);
}

export function ninsorAgentPluginForCapability(capability: string): string | undefined {
  return ownershipForCapability(capability)?.ninsorAgentPlugin;
}

export function appPluginForCapability(capability: string): string | undefined {
  return ownershipForCapability(capability)?.appPlugin;
}

export function pluginIdForCapability(capability: string): string | undefined {
  return ownershipForCapability(capability)?.pluginId;
}

export function listPassthroughEligible(): readonly CapabilityOwnership[] {
  return CAPABILITY_OWNERSHIP.filter((entry) => entry.passthrough);
}

export function listAppOwned(): readonly CapabilityOwnership[] {
  return CAPABILITY_OWNERSHIP.filter((entry) => !entry.passthrough);
}

export interface ActiveCapabilityBackend {
  capability: string;
  backendId: string;
  pluginId?: string;
}

export interface CapabilityOwnershipConflict {
  capability: string;
  backends: readonly ActiveCapabilityBackend[];
}

export function findCapabilityOwnershipConflicts(
  backends: readonly ActiveCapabilityBackend[],
): readonly CapabilityOwnershipConflict[] {
  const grouped = new Map<string, Map<string, ActiveCapabilityBackend>>();
  for (const backend of backends) {
    if (!backend.capability.trim() || !backend.backendId.trim()) continue;
    const byBackend = grouped.get(backend.capability) ?? new Map();
    byBackend.set(backend.backendId, backend);
    grouped.set(backend.capability, byBackend);
  }
  return [...grouped.entries()]
    .filter(([, entries]) => entries.size > 1)
    .map(([capability, entries]) => ({ capability, backends: [...entries.values()] }))
    .sort((a, b) => a.capability.localeCompare(b.capability));
}

export function assertNoCapabilityOwnershipConflicts(
  backends: readonly ActiveCapabilityBackend[],
): void {
  const conflicts = findCapabilityOwnershipConflicts(backends);
  if (conflicts.length === 0) return;
  const detail = conflicts
    .map((conflict) => `${conflict.capability}: ${conflict.backends.map((backend) => backend.backendId).join(", ")}`)
    .join("; ");
  throw new Error(`capability ownership conflict (${detail})`);
}

export const CAPABILITY_TO_PLUGIN_ID: ReadonlyMap<string, string> = new Map(
  CAPABILITY_OWNERSHIP.map((entry) => [entry.capability, entry.pluginId]),
);
