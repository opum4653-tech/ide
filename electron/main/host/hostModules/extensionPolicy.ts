/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ExtensionPolicyAction = "allow" | "deny" | "needs-review";

export interface ExtensionPolicyDecision {
  action: ExtensionPolicyAction;
  reason: string;
}

export interface ExtensionPolicyInput {
  id: string;
   
  packageName?: string;
   
  builtIn?: boolean;
}

export interface ExtensionPolicy {

  decide(input: ExtensionPolicyInput): ExtensionPolicyDecision;
}

export interface ExtensionPolicyOptions {
   
  allowBuiltins?: boolean;
   
  allowlistPackageNames?: readonly string[];
   
  denylistPackageNames?: readonly string[];
   
  needsReviewIds?: readonly string[];
   
  needsReviewPackageNames?: readonly string[];
}

function asStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function asPackageName(input: ExtensionPolicyInput): string | undefined {
  if (typeof input.packageName === "string" && input.packageName.length > 0) {
    return input.packageName;
  }
  return undefined;
}

export function createExtensionPolicy(
  options: ExtensionPolicyOptions = {},
): ExtensionPolicy {
  const allowBuiltins = options.allowBuiltins !== false;  
  const allowlist = asStringArray(options.allowlistPackageNames);
  const denylist = asStringArray(options.denylistPackageNames);
  const needsReviewIds = asStringArray(options.needsReviewIds);
  const needsReviewPackages = asStringArray(options.needsReviewPackageNames);

  return {
    decide(input) {
      if (!input || typeof input !== "object" || typeof input.id !== "string" || input.id.length === 0) {
        return { action: "deny", reason: "missing id" };
      }
      const id = input.id;
      const packageName = asPackageName(input);

      if (packageName && denylist.includes(packageName)) {
        return { action: "deny", reason: `package "${packageName}" is in denylist` };
      }

      if (needsReviewIds.includes(id)) {
        return { action: "needs-review", reason: `id "${id}" requires manual review` };
      }
      if (packageName && needsReviewPackages.includes(packageName)) {
        return { action: "needs-review", reason: `package "${packageName}" requires manual review` };
      }

      if (allowBuiltins && input.builtIn === true) {
        return { action: "allow", reason: "NinIDE builtin extension" };
      }

      if (packageName && allowlist.includes(packageName)) {
        return { action: "allow", reason: `package "${packageName}" is allowlisted` };
      }

      return { action: "deny", reason: "extension is not allowlisted" };
    },
  };
}

export interface ExtensionPolicyReport {
  total: number;
  allowed: number;
  denied: number;
  needsReview: number;
  entries: ReadonlyArray<{
    input: ExtensionPolicyInput;
    decision: ExtensionPolicyDecision;
  }>;
}

export function describeExtensionPolicyReport(
  decisions: ReadonlyArray<{ input: ExtensionPolicyInput; decision: ExtensionPolicyDecision }>,
): ExtensionPolicyReport {
  let allowed = 0;
  let denied = 0;
  let needsReview = 0;
  for (const entry of decisions) {
    if (entry.decision.action === "allow") allowed += 1;
    else if (entry.decision.action === "deny") denied += 1;
    else if (entry.decision.action === "needs-review") needsReview += 1;
  }
  return Object.freeze({
    total: decisions.length,
    allowed,
    denied,
    needsReview,
    entries: decisions,
  });
}
