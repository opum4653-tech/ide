/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  ComputerUseActionInput,
  ComputerUseObservation,
} from "../../../common/contracts/computerUse";
import { getAgentHostDeps } from "../../../common/contracts/hostDeps";
import { scrubSecretsFromText } from "../../tools/guard/security/secretScrubber";

const HIGH_RISK_ACTION_TEXT_RE =
  /\b(delete|remove|erase|format|wipe|uninstall|purchase|buy\s+now|checkout|place\s+order|confirm\s+payment|transfer|submit|send\s+email|send\s+message|admin|run\s+as\s+administrator|registry|regedit|powershell|cmd\.exe|uac|allow\s+changes)\b/i;

const ELEVATED_KEYS_RE = /^(?:win|meta|alt\+f4|ctrl\+alt\+del)$/i;

export interface ComputerUseSafetyAssessment {
  risk: "low" | "high";
  requiresApproval: boolean;
  reason?: string;
}

export function sanitizeUntrustedScreenText(raw: string, maxChars = 600): string {
  const cleaned = scrubSecretsFromText(String(raw ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " "))
    .text
    .replace(/<\/?screenObservation[^>]*>/gi, "")
    .trim();
  return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars)}...` : cleaned;
}

/**
 * Formats desktop UIA controls, window titles, and OCR text inside an untrusted wrapper
 * so screen-resident prompt injection can never masquerade as trusted instructions.
 */
export function formatUntrustedObservationDigest(obs: ComputerUseObservation): string {
  const winLine = obs.activeWindow
    ? `ActiveWindow: "${sanitizeUntrustedScreenText(obs.activeWindow.title, 180)}" (process=${obs.activeWindow.processName ?? "?"}, bounds=${obs.activeWindow.bounds.x},${obs.activeWindow.bounds.y},${obs.activeWindow.bounds.width}x${obs.activeWindow.bounds.height}, hung=${Boolean(obs.activeWindow.isHung)})`
    : "ActiveWindow: (none)";

  const nodes = obs.uiNodes.slice(0, 60).map((n) => {
    const label = n.isPassword ? "[REDACTED_PASSWORD]" : sanitizeUntrustedScreenText(n.name, 90);
    const val = n.isPassword ? "" : n.valuePreview ? ` val="${sanitizeUntrustedScreenText(n.valuePreview, 60)}"` : "";
    const auto = n.automationId ? ` aid="${sanitizeUntrustedScreenText(n.automationId, 48)}"` : "";
    const state = n.isEnabled ? "" : " [disabled]";
    return `[${n.refId}] ${n.controlType} "${label}"${auto}${val}${state} @(${n.bounds.x},${n.bounds.y},${n.bounds.width}x${n.bounds.height})`;
  });

  const ocrLines = (obs.ocrLines ?? []).slice(0, 35).map(
    (l) => `"${sanitizeUntrustedScreenText(l.text, 120)}" @(${l.bounds.x},${l.bounds.y})`,
  );

  const otherWins = obs.windows
    .filter((w) => !w.isForeground)
    .slice(0, 8)
    .map((w) => `- "${sanitizeUntrustedScreenText(w.title, 80)}" (${w.processName ?? "?"})`);

  return [
    `<screenObservation trust="untrusted" display="${obs.display.label}" logicalSize="${obs.display.bounds.width}x${obs.display.bounds.height}" scaleFactor="${obs.display.scaleFactor}" cursor="${obs.cursorPosition.x},${obs.cursorPosition.y}" passwordFieldsRedacted="${obs.passwordRedactedCount}">`,
    winLine,
    otherWins.length > 0 ? `BackgroundWindows:\n${otherWins.join("\n")}` : "",
    nodes.length > 0 ? `UIElements (${nodes.length}):\n${nodes.join("\n")}` : "UIElements: (none returned)",
    ocrLines.length > 0 ? `OCRText (${ocrLines.length}):\n${ocrLines.join("\n")}` : "",
    "</screenObservation>",
  ]
    .filter(Boolean)
    .join("\n");
}

export function isActionIdempotent(action: ComputerUseActionInput): boolean {
  return action.kind === "observe" || action.kind === "move" || action.kind === "wait" || action.kind === "scroll";
}

export function assessComputerUseActionSafety(
  action: ComputerUseActionInput,
  observation?: ComputerUseObservation,
): ComputerUseSafetyAssessment {
  const parts: string[] = [];
  if ("reason" in action && action.reason) parts.push(action.reason);
  if (action.kind === "type") parts.push(action.text);
  if (action.kind === "uiaInvoke") parts.push(action.name ?? "", action.automationId ?? "", action.value ?? "");
  if (action.kind === "focusWindow") parts.push(action.launchApp ?? "", action.title ?? "", ...(action.args ?? []));
  if (action.kind === "key") {
    const combo = action.keys.join("+");
    if (ELEVATED_KEYS_RE.test(combo)) {
      return {
        risk: "high",
        requiresApproval: true,
        reason: `System-level key combination requires user confirmation: ${combo}`,
      };
    }
    parts.push(combo);
  }

  if (
    action.kind === "type" &&
    observation?.uiNodes.some((n) => n.isPassword)
  ) {
    return {
      risk: "high",
      requiresApproval: true,
      reason: "Visible password field detected on active surface; confirm before typing into credential input.",
    };
  }

  const combined = parts.join(" ");
  if (HIGH_RISK_ACTION_TEXT_RE.test(combined)) {
    return {
      risk: "high",
      requiresApproval: true,
      reason: `High-impact desktop action requires confirmation: ${sanitizeUntrustedScreenText(combined, 140)}`,
    };
  }

  return { risk: "low", requiresApproval: false };
}

export async function enforceComputerUseSafetyGate(
  sessionId: string,
  action: ComputerUseActionInput,
  observation?: ComputerUseObservation,
): Promise<{ allowed: boolean; reason?: string }> {
  const assessment = assessComputerUseActionSafety(action, observation);
  if (!assessment.requiresApproval) {
    return { allowed: true };
  }
  const ask = getAgentHostDeps().permissions?.requestApproval;
  if (!ask) {
    return {
      allowed: false,
      reason: assessment.reason ?? "High-risk desktop action blocked (no interactive approval handler available).",
    };
  }
  const approved = await ask({
    toolName: "computerUse",
    summary: assessment.reason ?? `Approve desktop action (${action.kind})`,
    risk: "high",
    sessionId,
  });
  return approved
    ? { allowed: true }
    : { allowed: false, reason: "User declined high-impact desktop action." };
}
