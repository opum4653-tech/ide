/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  Security risk classification & confirmation policies adapted from OpenHands SDK (MIT License).
 *--------------------------------------------------------------------------------------------*/

export type SdkSecurityRisk = "unknown" | "low" | "medium" | "high";

const RISK_ORDER: Record<SdkSecurityRisk, number> = {
  unknown: 0,
  low: 1,
  medium: 2,
  high: 3,
};

export function riskRank(risk: SdkSecurityRisk): number {
  return RISK_ORDER[risk] ?? 0;
}

/**
 * Returns true if `risk` is at or above `threshold` (reflexive comparison matching
 * OpenHands `SecurityRisk.is_riskier`, returning false if either level is `unknown`).
 */
export function isRiskierThan(risk: SdkSecurityRisk, threshold: SdkSecurityRisk): boolean {
  if (risk === "unknown" || threshold === "unknown") return false;
  return riskRank(risk) >= riskRank(threshold);
}

export type ConfirmationPolicy =
  | { kind: "always" }
  | { kind: "never" }
  | {
      kind: "confirmRisky";
      threshold: Exclude<SdkSecurityRisk, "unknown">;
      confirmUnknown?: boolean;
    };

export const ALWAYS_CONFIRM_POLICY: ConfirmationPolicy = { kind: "always" };
export const NEVER_CONFIRM_POLICY: ConfirmationPolicy = { kind: "never" };

export function createRiskBasedConfirmationPolicy(
  threshold: Exclude<SdkSecurityRisk, "unknown"> = "high",
  confirmUnknown = true,
): ConfirmationPolicy {
  return { kind: "confirmRisky", threshold, confirmUnknown };
}

export function shouldConfirmAction(
  policy: ConfirmationPolicy,
  risk: SdkSecurityRisk = "unknown",
): boolean {
  switch (policy.kind) {
    case "always":
      return true;
    case "never":
      return false;
    case "confirmRisky": {
      if (risk === "unknown") return policy.confirmUnknown ?? true;
      return isRiskierThan(risk, policy.threshold);
    }
  }
}

export type ToolAccessKind = "readonly" | "write" | "exec" | "network" | "destructive";

const DESTRUCTIVE_SHELL_RE = /\b(rm\s+-[rf]{1,2}|del\s+\/[fq]|rmdir\s+\/s|remove-item\s+-recurse|format\s+|mkfs|dd\s+if=|git\s+push\s+(-f|--force)|git\s+reset\s+--hard|taskkill\s+\/f|kill\s+-9)\b/i;

export interface ToolRiskAssessment {
  risk: SdkSecurityRisk;
  reason?: string;
}

/**
 * Classifies unified action security risk across all tool families (filesystem, shell, network, AST, process).
 */
export function classifyToolSecurityRisk(
  toolName: string,
  access: ToolAccessKind,
  input: Record<string, unknown> = {},
  guardReason?: string,
): ToolRiskAssessment {
  const normalized = toolName.trim().toLowerCase();
  if (access === "destructive" || normalized === "fstrash" || normalized === "prockill") {
    return {
      risk: "high",
      reason: guardReason || `Destructive operation (${toolName})`,
    };
  }
  if (access === "exec") {
    const command = String(input.command ?? input.cmd ?? input.input ?? "").trim();
    if (guardReason || (command && DESTRUCTIVE_SHELL_RE.test(command))) {
      return {
        risk: "high",
        reason: guardReason || "Command includes destructive or force-overwrite flags",
      };
    }
    return {
      risk: "medium",
      reason: `Executes shell/process command (${toolName})`,
    };
  }
  if (access === "network") {
    return {
      risk: "medium",
      reason: guardReason || `External network access (${toolName})`,
    };
  }
  if (access === "write") {
    if (guardReason) {
      return { risk: "medium", reason: guardReason };
    }
    return { risk: "low" };
  }
  return { risk: "low" };
}
