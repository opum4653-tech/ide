/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, ShieldOff, ShieldCheck, Users } from "lucide-react";
import { localize } from "@ninide/nls";
import { Skeleton } from "@ninide/ui-primitives";
import {
  casdoorListUsers,
  casdoorListMemberRevocations,
  casdoorSetMemberRevocation,
  casdoorStatus,
} from "@/lib/casdoor/casdoorClient";
import type { CasdoorUserSummary } from "@/lib/casdoor/casdoorClient";
import type { CasdoorMemberRevocation } from "@ninide/auth-casdoor";

function SectionShell({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="settings-section">
      <h2 className="settings-section__title">{title}</h2>
      {desc && <p className="settings-section__desc">{desc}</p>}
      <div className="settings-section__body">{children}</div>
    </div>
  );
}

function describeError(error: unknown): string {
  if (!error) return localize("account.common.operationFailed", "Operation failed");
  if (error instanceof Error) return error.message.replace(/^Error:\s*/, "");
  return String(error).replace(/^Error:\s*/, "");
}

export function TenantMembersPanel() {
  const [owner, setOwner] = useState<string | null>(null);
  const [members, setMembers] = useState<CasdoorUserSummary[]>([]);
  const [revocations, setRevocations] = useState<CasdoorMemberRevocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busySubject, setBusySubject] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const revokedBySubject = useMemo(() => {
    const map = new Map<string, CasdoorMemberRevocation>();
    for (const entry of revocations) {
      if (entry.revoked) map.set(entry.subject, entry);
    }
    return map;
  }, [revocations]);

  const reload = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const session = await casdoorStatus().catch(() => null);
      const orgOwner = session?.identity?.owner ?? null;
      setOwner(orgOwner);
      if (!orgOwner) {
        setMembers([]);
        setRevocations([]);
        return;
      }
      const [users, revokes] = await Promise.all([
        casdoorListUsers({ owner: orgOwner }).catch((error) => {
          setMessage({ kind: "warn", text: localize("account.members.loadFailed", "Failed to load members: {0}", describeError(error)) });
          return [] as CasdoorUserSummary[];
        }),
        casdoorListMemberRevocations().catch((error) => {
          setMessage({ kind: "warn", text: localize("account.members.revocationsLoadFailed", "Failed to load revocations: {0}", describeError(error)) });
          return [] as CasdoorMemberRevocation[];
        }),
      ]);
      setMembers(users.filter((user) => user.owner === orgOwner));
      setRevocations(revokes);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const handleToggle = useCallback(async (subject: string, nextRevoked: boolean) => {
    setBusySubject(subject);
    try {
      const result = await casdoorSetMemberRevocation(
        subject,
        nextRevoked,
        nextRevoked
          ? localize("account.members.reasonRevoked", "Manually revoked by administrator")
          : localize("account.members.reasonRestored", "Manually restored by administrator"),
      );
      await reload();
      if (result.revoked) {
        setMessage({ kind: "ok", text: localize("account.members.revokedNotice", "Revoked {0}", subject) });
      } else {
        setMessage({ kind: "ok", text: localize("account.members.restoredNotice", "Restored {0}", subject) });
      }
    } catch (error) {
      setMessage({ kind: "err", text: describeError(error) });
    } finally {
      setBusySubject(null);
    }
  }, [reload]);

  return (
    <SectionShell
      title={localize("account.members.title", "Tenant Members")}
      desc={localize("account.members.desc", "View members in the current organization, their groups, and revocation status. Revoking immediately invalidates that subject's sessions on the Gateway until manually restored.")}
    >
      {!owner ? (
        <p className="settings-hint">{localize("account.members.signInRequired", "Sign in to your enterprise account first to browse the member list.")}</p>
      ) : (
        <p className="settings-hint">
          {localize("account.members.summary", "Current organization: {0} · {1} members · {2} revoked", owner, members.length, revocations.length)}
        </p>
      )}

      <div className="account-section" data-testid="tenant-members-section">
        <div className="account-section__header">
          <h3 className="account-section__title">
            <Users size={16} /> {localize("account.members.heading", "Members")}
          </h3>
          <button className="settings-btn" onClick={reload} disabled={loading}>
            <RefreshCw size={14} /> {localize("account.common.refresh", "Refresh")}
          </button>
        </div>
        {loading && members.length === 0 ? (
          <div className="settings-hint" role="status" aria-busy="true">
            <Skeleton count={4} height={24} />
          </div>
        ) : members.length === 0 ? (
          <p className="settings-hint">{localize("account.members.empty", "No members in this organization. Add members via the Casdoor admin console or invitation API.")}</p>
        ) : (
          <ul className="shortcuts-list" data-testid="tenant-members-list">
            {members.map((user) => {
              const subject = `${user.owner}/${user.name}`;
              const revocation = revokedBySubject.get(subject);
              const forbidden = user.isForbidden === true || revocation !== undefined;
              const groups = user.groups?.length ? user.groups.join(", ") : "—";
              return (
                <li key={subject} className="shortcuts-list__row" data-testid={`tenant-member-row-${user.name}`}>
                  <div className="shortcuts-list__row-meta">
                    <span className="shortcuts-list__action">
                      {user.displayName || user.name} · {user.email ?? user.phone ?? "—"}
                      {user.isAdmin ? <span className="settings-msg--ok"> · {localize("account.members.adminBadge", "Admin")}</span> : null}
                      {forbidden ? <span className="settings-msg--err"> · {localize("account.members.revokedBadge", "Revoked")}</span> : null}
                    </span>
                    <span className="shortcuts-list__key">
                      {localize("account.members.subjectLabel", "Subject")}: {subject} · {localize("account.members.groupsLabel", "Groups")}: {groups}
                      {user.createdTime ? ` · ${localize("account.members.createdAt", "Created")} ${new Date(user.createdTime).toLocaleString()}` : ""}
                    </span>
                    {revocation?.reason ? (
                      <span className="shortcuts-list__key">{localize("account.members.revokeReason", "Revocation reason")}: {revocation.reason}</span>
                    ) : null}
                  </div>
                  <button
                    className="settings-btn settings-btn--ghost"
                    data-testid={`tenant-member-toggle-${user.name}`}
                    onClick={() => handleToggle(subject, !forbidden)}
                    disabled={busySubject === subject || !owner}
                  >
                    {forbidden ? (
                      <>
                        <ShieldCheck size={14} /> {localize("account.members.restore", "Restore")}
                      </>
                    ) : (
                      <>
                        <ShieldOff size={14} /> {localize("account.members.revoke", "Revoke")}
                      </>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {message && (
        <p
          className={`settings-msg ${message.kind === "ok" ? "settings-msg--ok" : message.kind === "warn" ? "settings-msg--warn" : "settings-msg--err"}`}
          data-testid="tenant-members-message"
          role={message.kind === "err" ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </SectionShell>
  );
}

export default TenantMembersPanel;
