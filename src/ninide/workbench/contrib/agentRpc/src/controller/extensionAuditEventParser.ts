/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ExtensionAuditAction = "allow" | "deny" | "needs-review";

export interface ExtensionAuditDecision {
  id: string;
  packageName?: string;
  builtIn?: boolean;
  action: ExtensionAuditAction;
  reason: string;
}

export interface ExtensionAuditReport {
  generatedAt: string;
  total: number;
  allowed: number;
  denied: number;
  needsReview: number;
  decisions: ExtensionAuditDecision[];
}

export interface ExtensionAuditSummary {
   
  latest: string | null;
   
  reports: number;
   
  totalAllowed: number;
   
  totalDenied: number;
   
  totalNeedsReview: number;
   
  lastDecisionCount: number;
}

const VALID_ACTIONS: readonly ExtensionAuditAction[] = ["allow", "deny", "needs-review"];

function isDecision(value: unknown): value is ExtensionAuditDecision {
  if (!value || typeof value !== "object") return false;
  const d = value as Record<string, unknown>;
  if (typeof d.id !== "string" || d.id.length === 0) return false;
  if (typeof d.action !== "string" || !VALID_ACTIONS.includes(d.action as ExtensionAuditAction)) return false;
  if (typeof d.reason !== "string") return false;
  if (d.packageName !== undefined && typeof d.packageName !== "string") return false;
  if (d.builtIn !== undefined && typeof d.builtIn !== "boolean") return false;
  return true;
}

export function isExtensionAuditReport(value: unknown): value is ExtensionAuditReport {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  if (typeof r.generatedAt !== "string" || r.generatedAt.length === 0) return false;
  if (typeof r.total !== "number" || !Number.isFinite(r.total) || r.total < 0) return false;
  if (typeof r.allowed !== "number" || !Number.isFinite(r.allowed) || r.allowed < 0) return false;
  if (typeof r.denied !== "number" || !Number.isFinite(r.denied) || r.denied < 0) return false;
  if (typeof r.needsReview !== "number" || !Number.isFinite(r.needsReview) || r.needsReview < 0) return false;
  if (!Array.isArray(r.decisions)) return false;

  for (const d of r.decisions) {
    if (!d || typeof d !== "object") return false;
    const decision = d as Record<string, unknown>;
    if (typeof decision.id !== "string" || decision.id.length === 0) return false;
    if (typeof decision.action !== "string" || !VALID_ACTIONS.includes(decision.action as ExtensionAuditAction)) return false;
    if (typeof decision.reason !== "string") return false;
  }
  return true;
}

export function parseExtensionAuditReport(value: unknown): ExtensionAuditReport | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (typeof r.generatedAt !== "string" || r.generatedAt.length === 0) return null;
  if (typeof r.total !== "number" || !Number.isFinite(r.total) || r.total < 0) return null;
  if (typeof r.allowed !== "number" || !Number.isFinite(r.allowed) || r.allowed < 0) return null;
  if (typeof r.denied !== "number" || !Number.isFinite(r.denied) || r.denied < 0) return null;
  if (typeof r.needsReview !== "number" || !Number.isFinite(r.needsReview) || r.needsReview < 0) return null;
  const total = Math.round(r.total);
  const allowed = Math.round(r.allowed);
  const denied = Math.round(r.denied);
  const needsReview = Math.round(r.needsReview);
  if (allowed + denied + needsReview !== total) return null;
  const decisions: ExtensionAuditDecision[] = [];
  if (Array.isArray(r.decisions)) {
    for (const entry of r.decisions) {
      if (!isDecision(entry)) continue;
      decisions.push({
        id: entry.id,
        packageName: entry.packageName,
        builtIn: entry.builtIn,
        action: entry.action,
        reason: entry.reason,
      });
    }
  }
  return {
    generatedAt: r.generatedAt,
    total,
    allowed,
    denied,
    needsReview,
    decisions,
  };
}

export function summarizeExtensionAuditReports(
  reports: readonly ExtensionAuditReport[],
): ExtensionAuditSummary {
  let latest: ExtensionAuditReport | null = null;
  let valid = 0;
  for (const r of reports) {
    if (!r || typeof r !== "object") continue;
    if (typeof r.generatedAt !== "string") continue;
    valid += 1;
    if (!latest || r.generatedAt > latest.generatedAt) {
      latest = r;
    }
  }
  if (!latest) {
    return {
      latest: null,
      reports: 0,
      totalAllowed: 0,
      totalDenied: 0,
      totalNeedsReview: 0,
      lastDecisionCount: 0,
    };
  }
  return {
    latest: latest.generatedAt,
    reports: valid,
    totalAllowed: latest.allowed,
    totalDenied: latest.denied,
    totalNeedsReview: latest.needsReview,

    lastDecisionCount: latest.total,
  };
}
