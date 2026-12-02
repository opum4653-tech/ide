/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { Laptop, RefreshCw, Trash2, Users } from "lucide-react";
import { localize } from "@ninide/nls";
import { Skeleton } from "@ninide/ui-primitives";
import {
  casdoorListSessions,
  casdoorUnregisterSession,
  casdoorStatus,
} from "@/lib/casdoor/casdoorClient";
import type { CasdoorSessionBinding, CasdoorSessionKind } from "@/lib/casdoor/casdoorClient";
import { confirm } from "@ninide/platform/electron-api";

function SectionShell({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="settings-section">
      <h2 className="settings-section__title">{title}</h2>
      {desc && <p className="settings-section__desc">{desc}</p>}
      <div className="settings-section__body">{children}</div>
    </div>
  );
}

const KIND_LABEL: Record<CasdoorSessionKind, string> = {
  desktop: "Desktop",
  web: "Web",
  automation: "Automation",
  team: "Team",
  session: "Session",
};

function describeError(error: unknown): string {
  if (!error) return localize("account.common.operationFailed", "Operation failed");
  if (error instanceof Error) return error.message.replace(/^Error:\s*/, "");
  return String(error).replace(/^Error:\s*/, "");
}

export function SessionManagementPanel() {
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<CasdoorSessionBinding[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const session = await casdoorStatus().catch(() => null);
      setTenantId(session?.tenantContext.activeTenantId ?? null);
      const list = await casdoorListSessions(100).catch((error) => {
        setMessage({ kind: "warn", text: localize("account.sessions.loadFailed", "Failed to load sessions: {0}", describeError(error)) });
        return [] as CasdoorSessionBinding[];
      });
      setSessions(list.filter((entry) => !entry.endedAt));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const byKind = useMemo(() => {
    const map = new Map<CasdoorSessionKind, number>();
    for (const session of sessions) {
      map.set(session.kind, (map.get(session.kind) ?? 0) + 1);
    }
    return map;
  }, [sessions]);

  const handleUnregister = useCallback(async (sessionId: string) => {

    if (!(await confirm(localize("account.sessions.confirmUnregister", "Revoke session {0}? Subsequent requests from this session will be rejected.", sessionId), { tone: "danger" }))) return;
    setBusyId(sessionId);
    try {
      await casdoorUnregisterSession(sessionId);
      await reload();
      setMessage({ kind: "ok", text: localize("account.sessions.revokedOne", "Revoked {0}", sessionId) });
    } catch (error) {
      setMessage({ kind: "err", text: describeError(error) });
    } finally {
      setBusyId(null);
    }
  }, [reload]);

  const handleUnregisterAll = useCallback(async () => {
    if (sessions.length === 0) return;
    if (!(await confirm(localize("account.sessions.confirmUnregisterAll", "Revoke all {0} active sessions?", sessions.length), { tone: "danger" }))) return;
    setBusyId("__all__");
    try {
      const results = await Promise.allSettled(sessions.map((session) => casdoorUnregisterSession(session.sessionId)));
      const failed = results.filter((result) => result.status === "rejected").length;
      await reload();
      setMessage({
        kind: failed === 0 ? "ok" : "warn",
        text: failed === 0
          ? localize("account.sessions.revokedAll", "Revoked {0} sessions", sessions.length)
          : localize("account.sessions.revokedPartial", "{0} succeeded, {1} failed", sessions.length - failed, failed),
      });
    } finally {
      setBusyId(null);
    }
  }, [sessions, reload]);

  return (
    <SectionShell
      title={localize("account.sessions.title", "Session Management")}
      desc={localize("account.sessions.desc", "View active Desktop, Web, Automation, and Team sessions under the current tenant, and revoke individual or all sessions. Revocation immediately causes the Gateway to reject subsequent requests using that sessionId.")}
    >
      {!tenantId ? (
        <p className="settings-hint">{localize("account.sessions.signInRequired", "Sign in and select a tenant first to view active sessions.")}</p>
      ) : (
        <p className="settings-hint">
          {localize("account.common.currentTenant", "Current tenant")}: <strong>{tenantId}</strong> · {localize("account.sessions.activeCount", "{0} active sessions", sessions.length)}
          {Array.from(byKind.entries()).map(([kind, count]) => ` · ${KIND_LABEL[kind]}=${count}`).join("")}
        </p>
      )}

      <div className="account-section" data-testid="session-management-section">
        <div className="account-section__header">
          <h3 className="account-section__title">
            <Users size={16} /> {localize("account.sessions.heading", "Active Sessions")}
          </h3>
          <div className="account-section__actions">
            <button className="settings-btn" onClick={reload} disabled={loading}>
              <RefreshCw size={14} /> {localize("account.common.refresh", "Refresh")}
            </button>
            <button
              className="settings-btn settings-btn--ghost"
              onClick={handleUnregisterAll}
              disabled={sessions.length === 0 || busyId !== null}
              data-testid="session-management-unregister-all"
            >
              <Trash2 size={14} /> {localize("account.sessions.revokeAll", "Revoke All")}
            </button>
          </div>
        </div>
        {loading && sessions.length === 0 ? (
          <div className="settings-hint" role="status" aria-busy="true">
            <Skeleton count={4} height={24} />
          </div>
        ) : sessions.length === 0 ? (
          <p className="settings-hint">{localize("account.sessions.empty", "No active sessions.")}</p>
        ) : (
          <ul className="shortcuts-list" data-testid="session-management-list">
            {sessions.map((session) => (
              <li key={session.sessionId} className="shortcuts-list__row" data-testid={`session-row-${session.sessionId}`}>
                <div className="shortcuts-list__row-meta">
                  <span className="shortcuts-list__action">
                    <Laptop size={12} /> {KIND_LABEL[session.kind]} · {session.subject}
                  </span>
                  <span className="shortcuts-list__key">
                    sessionId: {session.sessionId}
                    {session.deviceFingerprint ? ` · ${localize("account.sessions.deviceFingerprint", "Device fingerprint")}: ${session.deviceFingerprint}` : ""}
                  </span>
                  <span className="shortcuts-list__key">
                    {localize("account.sessions.scopes", "Scopes")}: {session.scopes.length > 0 ? session.scopes.join(", ") : "—"}
                  </span>
                  <span className="shortcuts-list__key">
                    {localize("account.sessions.started", "Started")} {new Date(session.startedAt).toLocaleString()} · {localize("account.sessions.lastActive", "Last active")} {new Date(session.lastSeenAt).toLocaleString()}
                  </span>
                </div>
                <button
                  className="settings-btn settings-btn--ghost"
                  data-testid={`session-unregister-${session.sessionId}`}
                  onClick={() => handleUnregister(session.sessionId)}
                  disabled={busyId === session.sessionId || busyId === "__all__"}
                >
                  <Trash2 size={14} /> {localize("account.sessions.revoke", "Revoke")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {message && (
        <p
          className={`settings-msg ${message.kind === "ok" ? "settings-msg--ok" : message.kind === "warn" ? "settings-msg--warn" : "settings-msg--err"}`}
          data-testid="session-management-message"
          role={message.kind === "err" ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </SectionShell>
  );
}

export default SessionManagementPanel;
