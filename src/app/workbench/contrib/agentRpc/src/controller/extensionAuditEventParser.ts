/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";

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

const extensionAuditActionSchema = z.enum(["allow", "deny", "needs-review"]);

const extensionAuditDecisionSchema = z.object({
  id: z.string().min(1),
  packageName: z.string().optional(),
  builtIn: z.boolean().optional(),
  action: extensionAuditActionSchema,
  reason: z.string(),
});

const extensionAuditReportSchema = z.object({
  generatedAt: z.string().min(1),
  total: z.number().finite().min(0),
  allowed: z.number().finite().min(0),
  denied: z.number().finite().min(0),
  needsReview: z.number().finite().min(0),
  decisions: z.array(extensionAuditDecisionSchema),
});

export function isExtensionAuditReport(value: unknown): value is ExtensionAuditReport {
  return extensionAuditReportSchema.safeParse(value).success;
}

export function parseExtensionAuditReport(value: unknown): ExtensionAuditReport | null {
  const headerParsed = z.object({
    generatedAt: z.string().min(1),
    total: z.number().finite().min(0),
    allowed: z.number().finite().min(0),
    denied: z.number().finite().min(0),
    needsReview: z.number().finite().min(0),
    decisions: z.array(z.unknown()).optional(),
  }).safeParse(value);
  if (!headerParsed.success) return null;
  const r = headerParsed.data;
  const total = Math.round(r.total);
  const allowed = Math.round(r.allowed);
  const denied = Math.round(r.denied);
  const needsReview = Math.round(r.needsReview);
  if (allowed + denied + needsReview !== total) return null;
  const decisions: ExtensionAuditDecision[] = [];
  for (const entry of r.decisions ?? []) {
    const parsed = extensionAuditDecisionSchema.safeParse(entry);
    if (parsed.success) decisions.push(parsed.data);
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
