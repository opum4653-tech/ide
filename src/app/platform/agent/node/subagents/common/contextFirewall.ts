/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { scrubSecretsFromText } from "../../tools/guard/security/secretScrubber";

export interface SubagentFirewallDigest {
  taskId: string;
  sessionId?: string;
  role: string;
  status: "completed" | "failed" | "cancelled" | "needs_input";
  outcome: string;
  filesTouched?: string[];
  observations?: string[];
  verificationResult?: string;
  errors?: string[];
  pendingApprovals?: string[];
  recoveryInfo?: string;
  tokensUsed?: number;
}

const MAX_OUTCOME_CHARS = 1_800;
const MAX_LIST_ITEMS = 12;
const MAX_ITEM_CHARS = 240;

function sanitizeList(items: readonly string[] | undefined): string[] {
  if (!items || items.length === 0) return [];
  return items
    .map((entry) => scrubSecretsFromText(String(entry ?? "").trim()).text.slice(0, MAX_ITEM_CHARS))
    .filter(Boolean)
    .slice(0, MAX_LIST_ITEMS);
}

/**
 * Context Firewall (`runSubagent` / `task.md` §6): ensures child subagents return only structured,
 * secret-scrubbed, size-bounded handoff digests rather than raw logs or full screenshot payloads.
 */
export function buildSubagentFirewallDigest(digest: SubagentFirewallDigest): SubagentFirewallDigest {
  const cleanOutcome = scrubSecretsFromText(String(digest.outcome ?? "").trim()).text.slice(0, MAX_OUTCOME_CHARS);
  const filesTouched = sanitizeList(digest.filesTouched);
  const observations = sanitizeList(digest.observations);
  const errors = sanitizeList(digest.errors);
  const pendingApprovals = sanitizeList(digest.pendingApprovals);
  const verificationResult = digest.verificationResult
    ? scrubSecretsFromText(digest.verificationResult.trim()).text.slice(0, 600)
    : undefined;
  const recoveryInfo = digest.recoveryInfo
    ? scrubSecretsFromText(digest.recoveryInfo.trim()).text.slice(0, 400)
    : undefined;

  return {
    taskId: digest.taskId,
    ...(digest.sessionId ? { sessionId: digest.sessionId } : {}),
    role: digest.role,
    status: digest.status,
    outcome: cleanOutcome || `Subagent '${digest.role}' finished with status ${digest.status}.`,
    ...(filesTouched.length > 0 ? { filesTouched } : {}),
    ...(observations.length > 0 ? { observations } : {}),
    ...(verificationResult ? { verificationResult } : {}),
    ...(errors.length > 0 ? { errors } : {}),
    ...(pendingApprovals.length > 0 ? { pendingApprovals } : {}),
    ...(recoveryInfo ? { recoveryInfo } : {}),
    ...(typeof digest.tokensUsed === "number" ? { tokensUsed: digest.tokensUsed } : {}),
  };
}
