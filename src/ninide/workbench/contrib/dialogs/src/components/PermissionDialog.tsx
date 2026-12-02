/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import { usePermissionStore, selectPermissionForSession } from "@ninide/ui-state/permission-store";
import { piResolvePermission } from "@ninide/ui-contract/pi-client";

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
  const menuRef = useRef<HTMLDivElement>(null);

  const resolve = async (optionId?: string, cancelled = false) => {
    if (!head || busy) return;
    setBusy(true);
    setMenuOpen(false);
    const id = head.requestId;
    dismiss(id, head.sessionId);
    try {
      await piResolvePermission(id, { optionId, cancelled });
    } catch (e) {
      console.error("resolve permission failed", e);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    setMenuOpen(false);
  }, [head?.requestId]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [menuOpen]);

  if (!head) return null;

  const allowOpt = head.options.find((o) => o.kind === "allow");
  const allowAlwaysOpt = head.options.find((o) => o.kind === "allow_always");
  const denyOpt = head.options.find((o) => o.kind === "deny");
  const commandHint = extractCommandHint(head.rawInput);
  const compactCommand = commandHint
    ? commandHint.length > 48 ? `${commandHint.slice(0, 45)}...` : commandHint
    : undefined;

  return (
    <div className="chat-card__approval chat-card__approval--banner" role="region" aria-label={localize("dialogs.permission.eyebrow", "Confirmation required")} data-testid="permission-inline-card">
      <div className="chat-card__approval-info">
        <span className="chat-card__approval-label">
          {head.title || localize("dialogs.permission.defaultTitle", "Allow agent to run action?")}
        </span>
        {commandHint && (
          <code className="chat-card__approval-preview" title={commandHint}>
            {commandHint}
          </code>
        )}
      </div>

      <div className="chat-card__approval-actions" ref={menuRef}>
        <div className="chat-card__approval-split">
          <button
            type="button"
            className="chat-card__approval-btn chat-card__approval-btn--allow chat-card__approval-btn--split-main"
            disabled={busy}
            onClick={() => void resolve(allowOpt?.optionId ?? "allow", false)}
          >
            {localize("common.allow", "Allow")}
          </button>
          <button
            type="button"
            className="chat-card__approval-btn chat-card__approval-btn--allow chat-card__approval-caret"
            disabled={busy}
            aria-label={localize("dialogs.permission.moreOptions", "More allow options")}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span className="codicon codicon-chevron-down" aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="chat-card__approval-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="chat-card__approval-item"
                onClick={() => void resolve(allowOpt?.optionId ?? "allow", false)}
              >
                {localize("dialogs.permission.allowSession", "Allow in This Session")}
              </button>
              <button
                type="button"
                role="menuitem"
                className="chat-card__approval-item"
                onClick={() => void resolve(allowAlwaysOpt?.optionId ?? "allow_always", false)}
              >
                {compactCommand
                  ? `Always Allow "${compactCommand}"`
                  : localize("dialogs.permission.alwaysAllowWorkspace", "Always Allow in Workspace")}
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          className="chat-card__approval-btn chat-card__approval-btn--deny"
          disabled={busy}
          onClick={() => void resolve(denyOpt?.optionId ?? "deny", true)}
        >
          {localize("common.deny", "Deny")}
        </button>
      </div>
    </div>
  );
}
