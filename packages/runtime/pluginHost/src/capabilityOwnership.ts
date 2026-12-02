/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface CapabilityOwnership {
   
  capability: string;
   
  piPlugin: string;
   
  ninidePlugin: string;
   
  serviceKey: string;
   
  passthrough: boolean;
   
  pluginId: string;
   
  note?: string;
}

export const CAPABILITY_OWNERSHIP: readonly CapabilityOwnership[] = [
   
  {
    capability: "mcp",
    piPlugin: "pi-mcp-adapter",
    ninidePlugin: "ninide-mcp-client",
    serviceKey: "mcpClient",
    passthrough: true,
    pluginId: "ninide-mcp-client",
  },
  {
    capability: "permission",
    piPlugin: "pi-permission-system",
    ninidePlugin: "ninide-authorization",
    serviceKey: "permission",
    passthrough: true,

    pluginId: "@gotgenes/pi-permission-system",
  },
  {
    capability: "goal",
    piPlugin: "pi-goal",
    ninidePlugin: "ninide-team",
    serviceKey: "team",
    passthrough: true,
    pluginId: "pi-goal",
  },
  {
    capability: "plan",
    piPlugin: "pi-plan-mode",
    ninidePlugin: "pi-plan-mode",
    serviceKey: "plan",
    passthrough: true,
    pluginId: "pi-plan-mode",
  },
  {
    capability: "task",
    piPlugin: "@juicesharp/rpiv-todo",
    ninidePlugin: "ninide-task",
    serviceKey: "task",
    passthrough: true,
    pluginId: "ninide-task",
  },
  {
    capability: "session",
    piPlugin: "pi-session",
    ninidePlugin: "ninide-session",
    serviceKey: "sessions",
    passthrough: true,
    pluginId: "ninide-session",
  },
  {
    capability: "fs",
    piPlugin: "pi-fs",
    ninidePlugin: "ninide-fs-local",
    serviceKey: "fsLocal",
    passthrough: true,
    pluginId: "ninide-fs-local",
  },
  {
    capability: "lens",
    piPlugin: "pi-lens",
    ninidePlugin: "pi-lens",
    serviceKey: "lens",
    passthrough: true,
    pluginId: "pi-lens",
  },
  {
    capability: "simplify",
    piPlugin: "pi-simplify",
    ninidePlugin: "pi-simplify",
    serviceKey: "simplify",
    passthrough: true,
    pluginId: "pi-simplify",
  },
  {
    capability: "hashline",
    piPlugin: "pi-hashline-edit-pro",
    ninidePlugin: "pi-hashline-edit-pro",
    serviceKey: "hashline",
    passthrough: true,
    pluginId: "pi-hashline-edit-pro",
  },
  {
    capability: "worktree",
    piPlugin: "@dietrichgebert/ponytail",
    ninidePlugin: "@dietrichgebert/ponytail",
    serviceKey: "worktree",
    passthrough: true,
    pluginId: "@dietrichgebert/ponytail",
  },
  {
    capability: "automation",
    piPlugin: "pi-goal-list-loop-audit",
    ninidePlugin: "pi-goal-list-loop-audit",
    serviceKey: "automation",
    passthrough: true,
    pluginId: "pi-goal-list-loop-audit",
  },

  {
    capability: "team",
    piPlugin: "pi-goal",
    ninidePlugin: "ninide-team",
    serviceKey: "team",
     
    passthrough: false,
    pluginId: "ninide-team",
    note: "team stays Cordis-owned; subagent delegation is pi-subagents, goal sub-capability is pi-goal.",
  },
  {
    capability: "team-subagent",
    piPlugin: "pi-subagents",
    ninidePlugin: "pi-subagents",
    serviceKey: "",
    passthrough: true,
    pluginId: "pi-subagents",
    note: "No Cordis wrapper exists by design; fully owned by pi-subagents.",
  },
  {
    capability: "team-goal",
    piPlugin: "pi-goal",
    ninidePlugin: "pi-goal",
    serviceKey: "",
    passthrough: true,
    pluginId: "pi-goal",
    note: "Goal sub-capability owned by pi-goal which exposes its own goal_* tools.",
  },
  {
    capability: "web",
    piPlugin: "pi-web-access",
    ninidePlugin: "pi-web-access",
    serviceKey: "",
    passthrough: true,
    pluginId: "pi-web-access",
    note: "Canonical short name 'web'; the test suite exercises both 'web' and 'web-access' spellings.",
  },
];

export function ownershipForCapability(capability: string): CapabilityOwnership | undefined {
  return CAPABILITY_OWNERSHIP.find((entry) => entry.capability === capability);
}

export function piPluginForCapability(capability: string): string | undefined {
  return ownershipForCapability(capability)?.piPlugin;
}

export function ninidePluginForCapability(capability: string): string | undefined {
  return ownershipForCapability(capability)?.ninidePlugin;
}

export function pluginIdForCapability(capability: string): string | undefined {
  return ownershipForCapability(capability)?.pluginId;
}

export function listPassthroughEligible(): readonly CapabilityOwnership[] {
  return CAPABILITY_OWNERSHIP.filter((entry) => entry.passthrough);
}

export function listNinIDEOwned(): readonly CapabilityOwnership[] {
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
