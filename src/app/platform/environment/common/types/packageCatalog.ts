/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ProviderId =
  | "openai" | "anthropic" | "google" | "deepseek" | "groq"
  | "mistral" | "xai" | "newapi" | "echo" | (string & {});

export interface NinsorAgentPackageCatalogEntry {
  readonly packageNames: readonly string[];
  readonly capability: string;
  readonly owner: string;
  readonly passthrough: boolean;
  readonly ninsorAgentPackageHint?: string;
  readonly capabilityLabel: string;
}

export const PI_PACKAGE_CATALOG: readonly NinsorAgentPackageCatalogEntry[] = [
  { packageNames: ["pi-mcp-adapter"], capability: "mcp", owner: "app-mcp-client", passthrough: true, ninsorAgentPackageHint: "pi-mcp-adapter", capabilityLabel: "MCP Client" },
  { packageNames: ["pi-permission-system"], capability: "permission", owner: "app-authorization", passthrough: true, ninsorAgentPackageHint: "pi-permission-system", capabilityLabel: "Permission System" },
  { packageNames: ["pi-goal", "pi-goal-x", "@narumitw/pi-goal"], capability: "goal", owner: "app-team", passthrough: true, ninsorAgentPackageHint: "pi-goal", capabilityLabel: "Goals / Teams" },
  { packageNames: ["pi-plan-mode", "@narumitw/pi-plan-mode", "@arvoretech/pi-plan-mode", "@plannotator/pi-extension"], capability: "plan", owner: "pi-plan-mode", passthrough: true, ninsorAgentPackageHint: "pi-plan-mode", capabilityLabel: "Plan Mode" },
  { packageNames: ["pi-todo", "pi-tasks", "pi-tasklist", "@narumitw/pi-todo", "@anthropic/pi-todo"], capability: "task", owner: "app-task", passthrough: true, ninsorAgentPackageHint: "@juicesharp/rpiv-todo", capabilityLabel: "Task List" },
  { packageNames: ["pi-session", "pi-sessions", "pi-history", "pi-bookmark", "pi-session-manager", "@anthropic/pi-session"], capability: "session", owner: "app-session", passthrough: true, ninsorAgentPackageHint: "pi-session", capabilityLabel: "Session Management" },
  { packageNames: ["pi-fs", "pi-filesystem", "pi-fs-tools", "pi-file-tools", "pi-filetree", "@anthropic/pi-fs"], capability: "fs", owner: "app-fs-local", passthrough: true, ninsorAgentPackageHint: "pi-fs", capabilityLabel: "File System" },
  { packageNames: ["pi-lens"], capability: "lens", owner: "pi-lens", passthrough: true, ninsorAgentPackageHint: "pi-lens", capabilityLabel: "Code Lens" },
  { packageNames: ["pi-simplify"], capability: "simplify", owner: "pi-simplify", passthrough: true, ninsorAgentPackageHint: "pi-simplify", capabilityLabel: "Code Simplification" },
  { packageNames: ["pi-hashline-edit-pro", "pi-hashline-edit"], capability: "hashline", owner: "pi-hashline-edit-pro", passthrough: true, ninsorAgentPackageHint: "pi-hashline-edit-pro", capabilityLabel: "Hashline Edit" },
  { packageNames: ["@dietrichgebert/ponytail", "ponytail"], capability: "worktree", owner: "@dietrichgebert/ponytail", passthrough: true, ninsorAgentPackageHint: "@dietrichgebert/ponytail", capabilityLabel: "Worktree Workspace" },
  { packageNames: ["pi-goal-list-loop-audit"], capability: "automation", owner: "pi-goal-list-loop-audit", passthrough: true, ninsorAgentPackageHint: "pi-goal-list-loop-audit", capabilityLabel: "Automation Queue Audit" },
];

export function findNinsorPackageCatalogEntry(packageName: string): NinsorAgentPackageCatalogEntry | undefined {
  if (!packageName) return undefined;
  return PI_PACKAGE_CATALOG.find((entry) => entry.packageNames.includes(packageName));
}
