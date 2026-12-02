/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { PermissionAction, PermissionMode, PermissionRule } from "@ninide/auth-permission";

export type { PermissionAction, PermissionMode, PermissionRule } from "@ninide/auth-permission";

export type PermissionViewMode = "all" | "allow" | "deny" | "ask";

export interface PermissionPanelProps {
  rules: PermissionRule[];
  mode: PermissionMode;
  onModeChange?: (mode: PermissionMode) => void | Promise<void>;
  onRuleAdd?: (rule: PermissionRule) => void | Promise<void>;
  onRuleDelete?: (rule: PermissionRule) => void | Promise<void>;
  onRuleToggle?: (rule: PermissionRule, nextAction: PermissionAction) => void | Promise<void>;
   
  loading?: boolean;
}

export interface PermissionOverrideDialogProps {
  open: boolean;
  sessionId: string | null;
  currentMode: PermissionMode;
  rules: PermissionRule[];
  onClose: () => void;
  onApply: (input: { mode: PermissionMode; rules: PermissionRule[] }) => void | Promise<void>;
}

export interface FolderTrustPanelProps {
   
  entries: ReadonlyArray<{ cwd: string; trusted: boolean; decidedAt?: string }>;
  onGrant?: (cwd: string) => void | Promise<void>;
  onRevoke?: (cwd: string) => void | Promise<void>;
   
  onAdd?: (cwd: string) => void | Promise<void>;
  loading?: boolean;
}

export const PERMISSION_ACTIONS: readonly PermissionAction[] = ["allow", "deny", "ask"];
export const PERMISSION_MODES: readonly PermissionMode[] = [
  "agent",
  "plan",
  "debug",
  "ask",
];

export function filterRules(rules: PermissionRule[], mode: PermissionViewMode): PermissionRule[] {
  if (mode === "all") return rules;
  return rules.filter((r) => r.action === mode);
}

export function formatRule(rule: PermissionRule): string {
  return rule.pattern ? `${rule.tool}(${rule.pattern})` : rule.tool;
}
