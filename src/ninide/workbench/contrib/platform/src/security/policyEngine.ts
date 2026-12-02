/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type PolicyType =
  | "model-whitelist"  
  | "skill-upload"  
  | "permission-mode"  
  | "sandbox-rules"  
  | "max-tokens-per-day"  
  | "disabled-features";  

export interface PolicyRule {
   
  type: PolicyType;
   
  value: unknown;
   
  priority?: number;
   
  source?: string;
}

export interface PolicySet {
  rules: PolicyRule[];
}

export function mergeRules(rules: PolicyRule[]): PolicySet {
  const byType = new Map<PolicyType, PolicyRule>();
  for (const rule of rules) {
    const existing = byType.get(rule.type);
    if (!existing) {
      byType.set(rule.type, rule);
      continue;
    }
     
    const existingPrio = existing.priority ?? 0;
    const newPrio = rule.priority ?? 0;
    if (newPrio >= existingPrio) byType.set(rule.type, rule);
  }
  return { rules: [...byType.values()] };
}

export function getPolicyValue<T>(set: PolicySet, type: PolicyType): T | undefined {
  return set.rules.find((r) => r.type === type)?.value as T | undefined;
}

export function isModelAllowed(set: PolicySet, modelId: string): boolean {
  const whitelist = getPolicyValue<string[]>(set, "model-whitelist");
  if (!whitelist || whitelist.length === 0) return true;  
  return whitelist.includes(modelId);
}

export function canUploadSkill(set: PolicySet): boolean {
  const allowed = getPolicyValue<boolean>(set, "skill-upload");
  return allowed !== false;  
}

export type PolicyPermissionMode = "agent" | "plan" | "debug" | "ask";

export function getLockedPermissionMode(set: PolicySet): PolicyPermissionMode | undefined {
  return getPolicyValue<PolicyPermissionMode>(set, "permission-mode");
}

export function getMaxTokensPerDay(set: PolicySet): number | undefined {
  return getPolicyValue<number>(set, "max-tokens-per-day");
}

export function isFeatureDisabled(set: PolicySet, feature: string): boolean {
  const disabled = getPolicyValue<string[]>(set, "disabled-features");
  if (!disabled) return false;
  return disabled.includes(feature);
}

export interface PolicyCheckResult {
  allowed: boolean;
  reason?: string;
}

export function checkPolicy(
  set: PolicySet,
  action: { kind: "use-model"; modelId: string } | { kind: "upload-skill" } | { kind: "use-feature"; feature: string },
): PolicyCheckResult {
  switch (action.kind) {
    case "use-model":
      if (!isModelAllowed(set, action.modelId)) {
        return { allowed: false, reason: `Model ${action.modelId} is not in the allowlist` };
      }
      return { allowed: true };
    case "upload-skill":
      if (!canUploadSkill(set)) {
        return { allowed: false, reason: "Policy forbids uploading skills" };
      }
      return { allowed: true };
    case "use-feature":
      if (isFeatureDisabled(set, action.feature)) {
        return { allowed: false, reason: `Feature ${action.feature} is disabled by policy` };
      }
      return { allowed: true };
  }
}

export function serializePolicySet(set: PolicySet): string {
  return JSON.stringify(set);
}
export function deserializePolicySet(json: string, fallback: PolicySet = { rules: [] }): PolicySet {
  try {
    const obj = JSON.parse(json) as PolicySet;
    if (!Array.isArray(obj.rules)) return fallback;
    return obj;
  } catch {
    return fallback;
  }
}
