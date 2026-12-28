/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import path from "path-browserify";
import { AlertTriangle, Check, ChevronDown, Shield, X } from "lucide-react";
import { localize } from "@app/nls";
import { DropdownMenu } from "@app/primitives";
import { checkCommandRisk, type RiskLevel } from "@app/platform/security/commandRisk";
import { usePermissionStore, selectPermissionForSession } from "@app/state/permissionStore";
import { ninsorAgentResolvePermission } from "@app/contract/ninsorAgentClient";

export function assessPermissionRisk(title: string | undefined, rawInput: unknown): RiskLevel {
  const hint = extractCommandHint(rawInput) ?? "";
  const combined = `${title ?? ""} ${hint}`.trim();
  const base = checkCommandRisk(hint || combined);
  if (base.level === "high") return "high";
  if (
    base.reasons.some((r) => r.includes("rm -rf")) ||
    /\b(rm\s+-[a-zA-Z]*[rR][a-zA-Z]*f|rm\s+-[a-zA-Z]*f[a-zA-Z]*[rR]|drop\s+table|format)\b/i.test(combined)
  ) {
    return "high";
  }
  if (base.level === "medium") return "medium";
  if (/\b(chmod|chown|npm\s+publish|overwrite)\b/i.test(combined)) return "medium";
  return "low";
}

function extractCommandHint(rawInput: unknown): string | undefined {
  if (!rawInput || typeof rawInput !== "object") return undefined;
  const obj = rawInput as Record<string, unknown>;
  for (const key of ["command", "cmd", "path", "file", "file_path", "url"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return undefined;
}

/**
 * Non-modal inline permission confirmation bar (Copilot-style, zero popup overlays).
 * Supports Allow once + split dropdown (Allow in Session / Always Allow command / Workspace) + Deny.
 */
export function PermissionInlineCard({ sessionId }: { sessionId: string | null }) {
  const head = usePermissionStore(selectPermissionForSession(sessionId));
  const dismiss = usePermissionStore((s) => s.dismiss);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const resolve = useCallback(async (optionId?: string, cancelled = false) => {
    if (!head || busy) return;
    setBusy(true);
    setMenuOpen(false);
    const id = head.requestId;
    dismiss(id, head.sessionId);
    try {
      await ninsorAgentResolvePermission(id, { optionId, cancelled });
    } catch (e) {
      console.error("resolve permission failed", e);
    } finally {
      setBusy(false);
    }
  }, [head, busy, dismiss]);

  useEffect(() => {
    setMenuOpen(false);
  }, [head?.requestId]);

  useEffect(() => {
    if (!head || busy) return;
    const allowId = head.options.find((o) => o.kind === "allow")?.optionId ?? "allow";
    const denyId = head.options.find((o) => o.kind === "deny")?.optionId ?? "deny";
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void resolve(allowId, false);
      } else if (event.shiftKey && event.key === "Backspace") {
        event.preventDefault();
        void resolve(denyId, true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [head, busy, resolve]);

  if (!head) return null;

  const allowOpt = head.options.find((o) => o.kind === "allow");
  const allowSessionOpt = head.options.find((o) => (o.kind as string) === "allow_session" || o.optionId === "allow_session");
  const allowAlwaysOpt = head.options.find((o) => o.kind === "allow_always");
  const denyOpt = head.options.find((o) => o.kind === "deny");
  const commandHint = extractCommandHint(head.rawInput);
  const riskLevel = assessPermissionRisk(head.title, head.rawInput);
  const shortTarget = (() => {
    if (!commandHint) return undefined;
    if (/[\\/]/.test(commandHint) && !/\s/.test(commandHint)) {
      const base = path.basename(commandHint.replace(/\\/g, "/"));
      if (base) return base;
    }
    return commandHint.length > 26 ? `${commandHint.slice(0, 23)}...` : commandHint;
  })();

  return (
    <div className="chat-card__approval chat-card__approval--banner" role="region" aria-label={localize("dialogs.permission.eyebrow", "Confirmation required")} data-testid="permission-inline-card">
      <div className="chat-card__approval-info">
        <span className="chat-card__approval-label">
          {head.title || localize("dialogs.permission.defaultTitle", "Allow agent to run action?")}
        </span>
        {riskLevel !== "low" && (
          <span
            className={`chat-card__risk-badge chat-card__risk-badge--${riskLevel}`}
            data-testid={`risk-alert-${riskLevel}`}
            role="status"
          >
            <AlertTriangle size={11} strokeWidth={2} aria-hidden="true" />
            <span>{riskLevel === "high" ? "High Risk" : "Elevated Risk"}</span>
          </span>
        )}
        {commandHint && (
          <code className="chat-card__approval-preview" title={commandHint}>
            {commandHint}
          </code>
        )}
      </div>

      <div className="chat-card__approval-actions">
        <div className="chat-card__approval-split">
          <button
            type="button"
            className="chat-card__approval-btn chat-card__approval-btn--allow chat-card__approval-btn--split-main"
            disabled={busy}
            title="Allow (Ctrl+Enter)"
            onClick={() => void resolve(allowOpt?.optionId ?? "allow", false)}
          >
            <Check size={11} strokeWidth={2.2} aria-hidden="true" />
            <span>{localize("common.allow", "Allow")}</span>
          </button>
          <DropdownMenu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            onClose={() => setMenuOpen(false)}
            align="right"
            preferredPosition="auto"
            className="chat-card__approval-dropdown"
            ariaLabel={localize("dialogs.permission.moreOptions", "More allow options")}
            trigger={
              <button
                type="button"
                className="chat-card__approval-btn chat-card__approval-btn--allow chat-card__approval-caret"
                disabled={busy}
                aria-label={localize("dialogs.permission.moreOptions", "More allow options")}
                aria-expanded={menuOpen}
              >
                <ChevronDown size={11} strokeWidth={2} aria-hidden="true" />
              </button>
            }
          >
            <button
              type="button"
              role="menuitem"
              className="app-dropdown__item"
              onClick={() => void resolve(allowSessionOpt?.optionId ?? "allow_session", false)}
            >
              <span className="app-dropdown__item-icon" aria-hidden="true">
                <Check size={12} strokeWidth={2} />
              </span>
              <span className="app-dropdown__item-label">
                {localize("dialogs.permission.allowSession", "Allow in this session")}
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="app-dropdown__item"
              onClick={() => void resolve(allowAlwaysOpt?.optionId ?? "allow_always", false)}
            >
              <span className="app-dropdown__item-icon" aria-hidden="true">
                <Shield size={12} strokeWidth={2} />
              </span>
              <span className="app-dropdown__item-label">
                {shortTarget
                  ? `Always allow "${shortTarget}"`
                  : localize("dialogs.permission.alwaysAllowWorkspace", "Always allow in workspace")}
              </span>
            </button>
          </DropdownMenu>
        </div>
        <button
          type="button"
          className="chat-card__approval-btn chat-card__approval-btn--deny"
          disabled={busy}
          title="Deny (Ctrl+Shift+Backspace)"
          onClick={() => void resolve(denyOpt?.optionId ?? "deny", true)}
        >
          <X size={11} strokeWidth={2} aria-hidden="true" />
          <span>{localize("common.deny", "Deny")}</span>
        </button>
      </div>
    </div>
  );
}
