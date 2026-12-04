/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { localize } from "@ninide/nls";
import { Button, Skeleton } from "@ninide/ui-primitives";
import { listen } from "@ninide/platform/electron-api";
import { piAuthStatus, type AuthStatus } from "@ninide/ui-contract/pi-client";
import {
  casdoorGetAiCapabilities,
  casdoorGetCommercialModelCatalog,
  casdoorGetCredits,
  casdoorListCreditLedger,
  casdoorLogin,
  casdoorLoginCapabilities,
  casdoorLogout,
  casdoorOpenManagement,
  casdoorRefresh,
  casdoorSaveConfig,
  casdoorSelectTenant,
  casdoorStatus,
  casdoorWorkbenchSummary,
  type CasdoorSessionView,
  type CasdoorWorkbenchSummary,
} from "@/lib/casdoor/casdoorClient";
import type {
  CasdoorAiCapabilities,
  CasdoorCommercialModelCatalog,
  CasdoorCreditAccount,
  CasdoorCreditLedgerEntry,
  CasdoorLoginCapabilities,
} from "@ninide/auth-casdoor";
import type { AccountSubTab } from "../controller/settingsNav";
import {
  AccountEnterpriseDrawer,
  CasdoorConfigForm,
  type CasdoorConfigDraft,
} from "./AccountEnterpriseDrawer";

export function AccountSettingsPage({
  initialSubTab = "billing",
}: {
  initialSubTab?: AccountSubTab;
} = {}) {
  const [subTab, setSubTab] = useState<AccountSubTab>(initialSubTab);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [casdoor, setCasdoor] = useState<CasdoorSessionView | null>(null);
  const [summary, setSummary] = useState<CasdoorWorkbenchSummary | null>(null);
  const [loginCaps, setLoginCaps] = useState<CasdoorLoginCapabilities | null>(null);
  const [credits, setCredits] = useState<CasdoorCreditAccount | null>(null);
  const [ledger, setLedger] = useState<CasdoorCreditLedgerEntry[]>([]);
  const [aiCaps, setAiCaps] = useState<CasdoorAiCapabilities | { configured: false } | null>(null);
  const [catalog, setCatalog] = useState<CasdoorCommercialModelCatalog | { configured: false } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"default" | "sms" | "wechat" | "refresh" | "logout" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [draft, setDraft] = useState<CasdoorConfigDraft>({
    issuer: "",
    clientId: "",
    redirectUri: "",
    smsProviderHint: "",
    wechatProviderHint: "",
  });

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [a, c, s, caps] = await Promise.all([
        piAuthStatus().catch(() => null),
        casdoorStatus().catch(() => null),
        casdoorWorkbenchSummary().catch(() => null),
        casdoorLoginCapabilities().catch(() => null),
      ]);
      setAuth(a);
      setCasdoor(c);
      setSummary(s);
      setLoginCaps(caps);
      if (c?.status === "signed_in" && c.tenantContext.activeTenantId) {
        const [acc, rows, ai, cat] = await Promise.all([
          casdoorGetCredits().catch(() => null),
          casdoorListCreditLedger(12).catch(() => []),
          casdoorGetAiCapabilities().catch(() => null),
          casdoorGetCommercialModelCatalog().catch(() => null),
        ]);
        setCredits(acc);
        setLedger(rows);
        setAiCaps(ai);
        setCatalog(cat);
      } else {
        setCredits(null);
        setLedger([]);
        setAiCaps(null);
        setCatalog(null);
      }
      if (c) {
        setDraft({
          issuer: c.config.issuer,
          clientId: c.config.clientId === "configured" ? "" : c.config.clientId,
          redirectUri: c.config.redirectUri,
          smsProviderHint: c.config.smsProviderHint,
          wechatProviderHint: c.config.wechatProviderHint,
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (casdoor?.status === "configuration_needed") setShowConfig(true);
  }, [casdoor?.status]);

  useEffect(() => {
    let disposed = false;
    let cleanAuth: (() => void) | undefined;
    void listen<CasdoorSessionView>("casdoor://auth", (ev) => {
      if (!disposed) {
        setCasdoor(ev.payload);
        void reload();
      }
    }).then((fn) => {
      if (disposed) fn();
      else cleanAuth = fn;
    });
    return () => {
      disposed = true;
      cleanAuth?.();
    };
  }, [reload]);

  const runAuthAction = async (mode: "default" | "sms" | "wechat" | "refresh" | "logout") => {
    setBusy(mode);
    setMessage(null);
    try {
      if (mode === "refresh") await casdoorRefresh();
      else if (mode === "logout") await casdoorLogout();
      else await casdoorLogin(mode);
      await reload();
    } catch (e) {
      setMessage(String(e).replace(/^Error:\s*/, ""));
    } finally {
      setBusy(null);
    }
  };

  const handleTenantChange = async (tenantId: string) => {
    setBusy("refresh");
    setMessage(null);
    try {
      await casdoorSelectTenant(tenantId);
      await reload();
    } catch (e) {
      setMessage(String(e).replace(/^Error:\s*/, ""));
    } finally {
      setBusy(null);
    }
  };

  const handleSaveConfig = async () => {
    setMessage(null);
    try {
      const { clientId, ...rest } = draft;
      await casdoorSaveConfig(clientId.trim() ? { ...rest, clientId: clientId.trim() } : rest);
      setShowConfig(false);
      await reload();
      setMessage(localize("settings.casdoor.configSaved", "Casdoor configuration saved"));
    } catch (e) {
      setMessage(String(e).replace(/^Error:\s*/, ""));
    }
  };

  const signedIn = summary?.status === "signed_in" && summary.identity && casdoor;

  return (
    <div className="settings-section" data-testid="settings-page-account">
      <h2 className="settings-section__title">{localize("settings.nav.account", "Account")}</h2>

      {loading ? (
        <div className="settings-group" style={{ padding: 18 }}>
          <Skeleton count={5} height={24} />
        </div>
      ) : (
        <>
          <div className="settings-group">
            {signedIn ? (
              <>
                <div className="settings-group__row">
                  <div className="settings-group__info">
                    <div className="settings-group__title">
                      {summary.identity!.displayName ?? summary.identity!.subject}
                    </div>
                    <div className="settings-group__desc">
                      {summary.identity!.email ?? summary.identity!.phone ?? localize("settings.casdoor.signedIn", "Signed in")}
                      {" · "}
                      {casdoor.provider ?? "Casdoor"}
                      {casdoor.tenantContext.plan ? ` · ${casdoor.tenantContext.plan.toUpperCase()}` : ""}
                    </div>
                  </div>
                  <div className="settings-group__control settings-group__control--inline">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void casdoorOpenManagement()}
                      disabled={!casdoor.tenantContext.membership?.isTenantAdmin && !summary.identity!.isAdmin}
                    >
                      {localize("settings.casdoor.openConsole", "Open Console")}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void runAuthAction("refresh")}
                      disabled={busy !== null}
                    >
                      {busy === "refresh" ? localize("settings.casdoor.refreshing", "Refreshing...") : localize("settings.casdoor.refreshSession", "Refresh")}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void runAuthAction("logout")}
                      disabled={busy !== null}
                    >
                      {busy === "logout" ? localize("settings.casdoor.signingOut", "Signing out...") : localize("settings.casdoor.signOut", "Sign Out")}
                    </Button>
                  </div>
                </div>

                <div className="settings-group__row">
                  <div className="settings-group__info">
                    <div className="settings-group__title">{localize("settings.casdoor.currentTenant", "Current Tenant")}</div>
                    <div className="settings-group__desc">
                      {localize("settings.casdoor.tenantIsolationHint", "Permissions and management actions are isolated by the active tenant.")}
                    </div>
                  </div>
                  <div className="settings-group__control">
                    <select
                      className="settings-select"
                      value={casdoor.tenantContext.activeTenantId ?? ""}
                      onChange={(e) => void handleTenantChange(e.target.value)}
                      disabled={busy !== null || casdoor.tenantContext.availableTenantIds.length === 0}
                    >
                      {casdoor.tenantContext.availableTenantIds.length === 0 ? (
                        <option value="">{localize("settings.casdoor.noAvailableTenants", "No available tenants")}</option>
                      ) : (
                        casdoor.tenantContext.availableTenantIds.map((id) => (
                          <option key={id} value={id}>
                            {id}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="settings-group__row">
                  <div className="settings-group__info">
                    <div className="settings-group__title">{localize("settings.casdoor.heading", "Casdoor Enterprise Sign-In")}</div>
                    <div className="settings-group__desc">
                      {localize("settings.casdoor.signedOutHint", "Sign in for workspace identity, enterprise tenants, credit wallets, and shared models.")}
                    </div>
                  </div>
                  <div className="settings-group__control settings-group__control--inline">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void runAuthAction("default")}
                      disabled={busy !== null || casdoor?.config.configured === false}
                    >
                      {busy === "default" ? localize("settings.casdoor.opening", "Opening...") : localize("settings.casdoor.enterpriseLoginBtn", "Enterprise Sign-In")}
                    </Button>
                    {loginCaps?.sms.enabled && (
                      <Button size="sm" variant="secondary" onClick={() => void runAuthAction("sms")} disabled={busy !== null}>
                        {localize("settings.casdoor.smsLoginBtn", "SMS Sign-In")}
                      </Button>
                    )}
                    {loginCaps?.wechat.enabled && (
                      <Button size="sm" variant="secondary" onClick={() => void runAuthAction("wechat")} disabled={busy !== null}>
                        {localize("settings.casdoor.wechatLoginBtn", "WeChat Sign-In")}
                      </Button>
                    )}
                    <Button size="sm" variant="secondary" onClick={() => setShowConfig((v) => !v)}>
                      {showConfig ? localize("settings.casdoor.collapseConfig", "Hide Config") : localize("settings.casdoor.configureCasdoor", "Configure")}
                    </Button>
                  </div>
                </div>
                {showConfig && (
                  <CasdoorConfigForm
                    draft={draft}
                    onChange={setDraft}
                    onSave={() => void handleSaveConfig()}
                    onCancel={() => setShowConfig(false)}
                  />
                )}
              </>
            )}

            {auth && auth.providers.length > 0 && (
              <div className="settings-group__row">
                <div className="settings-group__info">
                  <div className="settings-group__title">{localize("settings.account.byokModels", "Configured Personal API Providers")}</div>
                  <div className="settings-group__desc"><code>{auth.providers.join(", ")}</code></div>
                </div>
              </div>
            )}
          </div>

          {message && <p className="settings-msg">{message}</p>}
          {casdoor?.error && <p className="settings-msg settings-msg--warn">Casdoor: {casdoor.error}</p>}

          {credits && (
            <>
              <h3 className="settings-group-heading">{localize("settings.casdoor.creditsHeading", "Credits & Commercial Access")}</h3>
              <div className="settings-group" data-testid="casdoor-credit-account">
                <div className="settings-group__row">
                  <div className="settings-group__info">
                    <div className="settings-group__title">
                      {credits.balance.toLocaleString()} {localize("settings.casdoor.pointsUnit", "credits")}
                    </div>
                    <div className="settings-group__desc">
                      {localize("settings.casdoor.available", "Available: {0}", credits.available.toLocaleString())}
                      {" · "}
                      {localize("settings.casdoor.reserved", "Reserved: {0}", credits.reserved.toLocaleString())}
                      {" · "}
                      {localize("settings.casdoor.consumed", "Lifetime consumed: {0}", credits.lifetimeConsumed.toLocaleString())}
                    </div>
                  </div>
                </div>
                {ledger.length > 0 && (
                  <div className="settings-inline-drawer">
                    <ul className="shortcuts-list">
                      {ledger.slice(0, 6).map((entry) => (
                        <li key={entry.id} className="shortcuts-list__row">
                          <span className="shortcuts-list__action">
                            {entry.type} · {entry.amount.toLocaleString()} {localize("settings.casdoor.pointsUnit", "credits")}
                          </span>
                          <span className="shortcuts-list__key">
                            {entry.model ?? "—"} · {new Date(entry.createdAt).toLocaleString()}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {aiCaps && !("configured" in aiCaps) && (
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <div className="settings-group__title">New API Capabilities</div>
                      <div className="settings-group__desc">{aiCaps.models.length} gateway model(s) discovered</div>
                    </div>
                  </div>
                )}
                {catalog && !("configured" in catalog) && (
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <div className="settings-group__title">Commercial Catalog ({catalog.group ?? "Default"})</div>
                      <div className="settings-group__desc">{catalog.models.filter((m) => m.sellable).length} sellable model(s) verified</div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          <h3 className="settings-group-heading">{localize("settings.account.adminHeading", "Administration & Compliance")}</h3>
          <AccountEnterpriseDrawer activeTab={subTab} onTabChange={setSubTab} />
        </>
      )}
    </div>
  );
}
