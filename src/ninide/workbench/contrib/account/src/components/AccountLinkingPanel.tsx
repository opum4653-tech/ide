/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link2, RefreshCw, Unlink, ShieldCheck } from "lucide-react";
import { localize } from "@ninide/nls";
import { Skeleton } from "@ninide/ui-primitives";
import {
  casdoorListAccountLinking,
  casdoorUnlinkAccount,
  casdoorStatus,
} from "@/lib/casdoor/casdoorClient";
import type { CasdoorAccountLinkingOption } from "@/lib/casdoor/casdoorClient";

function SectionShell({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="settings-section">
      <h2 className="settings-section__title">{title}</h2>
      {desc && <p className="settings-section__desc">{desc}</p>}
      <div className="settings-section__body">{children}</div>
    </div>
  );
}

const PROVIDER_LABEL: Record<string, string> = {
  wechat: "WeChat",
  sms: "SMS",
  email: "Email",
  github: "GitHub",
  google: "Google",
  dingtalk: "DingTalk",
  feishu: "Feishu",
  ldap: "LDAP",
  oauth_generic: "OAuth",
  password: "Password",
};

function describeError(error: unknown): string {
  if (!error) return localize("account.common.operationFailed", "Operation failed");
  if (error instanceof Error) return error.message.replace(/^Error:\s*/, "");
  return String(error).replace(/^Error:\s*/, "");
}

function providerLabel(option: CasdoorAccountLinkingOption): string {
  const key = (option.type || option.provider || "password").toLowerCase();
  return PROVIDER_LABEL[key] || option.provider || option.type || localize("account.linking.unknownProvider", "Unknown");
}

export function AccountLinkingPanel() {
  const [owner, setOwner] = useState<string | null>(null);
  const [subject, setSubject] = useState<string | null>(null);
  const [options, setOptions] = useState<CasdoorAccountLinkingOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const session = await casdoorStatus().catch(() => null);
      const orgOwner = session?.identity?.owner;
      const sub = session?.identity?.subject;
      setOwner(orgOwner ?? null);
      setSubject(sub ?? null);
      if (!orgOwner || !sub) {
        setOptions([]);
        return;
      }
      const list = await casdoorListAccountLinking(orgOwner, sub).catch((error) => {
        setMessage({ kind: "warn", text: localize("account.linking.loadFailed", "Failed to load linked accounts: {0}", describeError(error)) });
        return [] as CasdoorAccountLinkingOption[];
      });
      setOptions(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const sorted = useMemo(
    () => [...options].sort((a, b) => {
      const ka = providerLabel(a);
      const kb = providerLabel(b);
      return ka.localeCompare(kb);
    }),
    [options],
  );

  const handleUnlink = useCallback(async (option: CasdoorAccountLinkingOption) => {
    if (!owner || !subject) return;
    const type = option.type || option.provider || "";
    const identifier = option.identifier || "";
    if (!type || !identifier) {
      setMessage({ kind: "warn", text: localize("account.linking.missingFields", "This linked account is missing required fields and cannot be unlinked.") });
      return;
    }
    setBusyKey(`${type}:${identifier}`);
    try {
      await casdoorUnlinkAccount({ owner, name: subject, type, identifier });
      await reload();
      setMessage({ kind: "ok", text: localize("account.linking.unlinked", "Unlinked {0} ({1})", providerLabel(option), identifier) });
    } catch (error) {
      setMessage({ kind: "err", text: describeError(error) });
    } finally {
      setBusyKey(null);
    }
  }, [owner, subject, reload]);

  return (
    <SectionShell
      title={localize("account.linking.title", "Account Linking")}
      desc={localize("account.linking.desc", "Manage all login identities for the current user (Password, WeChat, GitHub, Email, SMS, etc.). Once unlinked, that sign-in method can no longer be used for this account, so keep at least one active method.")}
    >
      {!owner || !subject ? (
        <p className="settings-hint">{localize("account.linking.signInRequired", "Sign in to your enterprise account first to view linked accounts.")}</p>
      ) : (
        <p className="settings-hint">
          {localize("account.linking.subject", "Subject")}: <strong>{subject}</strong> · {localize("account.linking.organization", "Organization")}: <strong>{owner}</strong>
        </p>
      )}

      <div className="account-section" data-testid="account-linking-section">
        <div className="account-section__header">
          <h3 className="account-section__title">
            <ShieldCheck size={16} /> {localize("account.linking.methodsHeading", "Sign-in Methods")}
          </h3>
          <button className="settings-btn" onClick={reload} disabled={loading}>
            <RefreshCw size={14} /> {localize("account.common.refresh", "Refresh")}
          </button>
        </div>
        {loading && sorted.length === 0 ? (
          <div className="settings-hint" role="status" aria-busy="true">
            <Skeleton count={3} height={24} />
          </div>
        ) : sorted.length === 0 ? (
          <p className="settings-hint">{localize("account.linking.empty", "No sign-in methods linked yet. Add a method via the Casdoor admin console or sign-in portal.")}</p>
        ) : (
          <ul className="shortcuts-list" data-testid="account-linking-list">
            {sorted.map((option) => {
              const key = `${option.type || option.provider || "password"}:${option.identifier || ""}`;
              const label = providerLabel(option);
              const identifier = option.identifier || "—";
              const linkedAt = option.linkedAt ? new Date(option.linkedAt).toLocaleString() : "—";
              const disabled = option.enabled === false;
              return (
                <li key={key} className="shortcuts-list__row">
                  <div className="shortcuts-list__row-meta">
                    <span className="shortcuts-list__action">
                      <Link2 size={12} /> {label} · {identifier}
                    </span>
                    <span className="shortcuts-list__key">
                      {localize("account.linking.linkedAt", "Linked at: {0}", linkedAt)}
                      {disabled ? <span className="settings-msg--warn"> · {localize("account.common.disabled", "Disabled")}</span> : null}
                    </span>
                  </div>
                  <button
                    className="settings-btn settings-btn--ghost"
                    data-testid={`account-linking-unlink-${key}`}
                    onClick={() => handleUnlink(option)}
                    disabled={busyKey === key || !option.identifier || !option.type}
                  >
                    <Unlink size={14} /> {localize("account.linking.unlink", "Unlink")}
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
          data-testid="account-linking-message"
          role={message.kind === "err" ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </SectionShell>
  );
}

export default AccountLinkingPanel;
