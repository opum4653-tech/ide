/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { KeyRound, RefreshCw, Search } from "lucide-react";
import { Spinner } from "@app/ui-primitives";
import { localize } from "@app/nls";
import {
  casdoorIntrospectToken,
  casdoorStatus,
} from "@/lib/casdoor/casdoorClient";
import type {
  CasdoorIntrospectInput,
  CasdoorTokenIntrospection,
} from "@/lib/casdoor/casdoorClient";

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

function formatEpoch(value: number | undefined): string {
  if (typeof value !== "number") return "—";
  try {
    const date = new Date(value * 1000);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString();
  } catch {
    return String(value);
  }
}

export function TokenIntrospectionPanel() {
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [token, setToken] = useState<string>("");
  const [hint, setHint] = useState<CasdoorIntrospectInput["tokenTypeHint"]>("access_token");
  const [result, setResult] = useState<CasdoorTokenIntrospection | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const session = await casdoorStatus().catch(() => null);
      if (cancelled) return;
      setTenantId(session?.tenantContext.activeTenantId ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleIntrospect = useCallback(async () => {
    const trimmed = token.trim();
    if (!trimmed) {
      setMessage({ kind: "warn", text: localize("account.token.emptyPrompt", "Paste or enter a token to inspect") });
      setResult(null);
      return;
    }
    setLoading(true);
    try {
      const data = await casdoorIntrospectToken({ token: trimmed, tokenTypeHint: hint });
      setResult(data);
      setMessage({
        kind: data.active ? "ok" : "warn",
        text: data.active
          ? localize("account.token.valid", "Token is active ({0} · {1})", data.tokenType ?? hint ?? "access_token", data.sub ?? data.username ?? localize("account.token.unknownSubject", "Unknown subject"))
          : localize("account.token.invalid", "Token is currently inactive on Casdoor (may be revoked or expired)"),
      });
    } catch (error) {
      setResult(null);
      setMessage({ kind: "err", text: localize("account.token.failed", "Introspection failed: {0}", describeError(error)) });
    } finally {
      setLoading(false);
    }
  }, [token, hint]);

  const handleReset = useCallback(() => {
    setResult(null);
    setMessage(null);
    setToken("");
    setHint("access_token");
  }, []);

  return (
    <SectionShell
      title={localize("account.token.title", "Token Introspection")}
      desc={localize("account.token.desc", "Validate any access_token or refresh_token via Casdoor /api/v1/introspect and inspect scope, expiration, subject, and jti. Every check is written to the audit log.")}
    >
      {!tenantId ? (
        <p className="settings-hint">{localize("account.token.signInRequired", "Sign in and select a tenant first to use Token Introspection.")}</p>
      ) : (
        <p className="settings-hint">{localize("account.common.currentTenant", "Current tenant")}: <strong>{tenantId}</strong> · {localize("account.token.requiresPermission", "Requires")} <code>tenant.users.read</code></p>
      )}

      <div className="account-section" data-testid="token-introspection-section">
        <div className="account-section__header">
          <h3 className="account-section__title">
            <KeyRound size={16} /> {localize("account.token.inputHeading", "Input Token")}
          </h3>
        </div>

        <div className="settings-row">
          <div className="settings-row__label">
            <span>{localize("account.token.tokenType", "Token Type")}</span>
          </div>
          <div className="settings-row__control">
            <label className="settings-radio">
              <input
                type="radio"
                name="token-type-hint"
                value="access_token"
                checked={hint === "access_token"}
                onChange={() => setHint("access_token")}
                data-testid="token-introspection-hint-access"
              />
              access_token
            </label>
            <label className="settings-radio">
              <input
                type="radio"
                name="token-type-hint"
                value="refresh_token"
                checked={hint === "refresh_token"}
                onChange={() => setHint("refresh_token")}
                data-testid="token-introspection-hint-refresh"
              />
              refresh_token
            </label>
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-row__label">
            <span>{localize("account.token.tokenValue", "Token Value")}</span>
          </div>
          <div className="settings-row__control">
            <textarea
              className="settings-textarea"
              rows={4}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder={localize("account.token.placeholder", "Paste full JWT or Opaque token…")}
              data-testid="token-introspection-input"
              spellCheck={false}
            />
          </div>
        </div>

        <div className="settings-actions">
          <button
            className="settings-btn"
            onClick={handleIntrospect}
            disabled={loading}
            data-testid="token-introspection-submit"
          >
            {loading ? <Spinner size={14} label="Introspecting token" /> : <Search size={14} />} {localize("account.token.inspect", "Introspect")}
          </button>
          <button
            className="settings-btn settings-btn--ghost"
            onClick={handleReset}
            disabled={loading}
            data-testid="token-introspection-reset"
          >
            <RefreshCw size={14} /> {localize("account.common.clear", "Clear")}
          </button>
        </div>
      </div>

      {result && (
        <div className="account-section" data-testid="token-introspection-result">
          <div className="account-section__header">
            <h3 className="account-section__title">
              <KeyRound size={16} /> {localize("account.token.resultHeading", "Introspection Result")}
            </h3>
            <span
              className={`account-badge ${result.active ? "account-badge--ok" : "account-badge--err"}`}
              data-testid="token-introspection-active-badge"
            >
              {result.active ? "active = true" : "active = false"}
            </span>
          </div>

          <ul className="shortcuts-list">
            <li className="shortcuts-list__row" data-testid="token-introspection-row-sub">
              <span className="shortcuts-list__action">{localize("account.token.fieldSub", "Subject (sub)")}</span>
              <span className="shortcuts-list__key">{result.sub ?? "—"}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-username">
              <span className="shortcuts-list__action">{localize("account.token.fieldUsername", "Username (username)")}</span>
              <span className="shortcuts-list__key">{result.username ?? "—"}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-client">
              <span className="shortcuts-list__action">{localize("account.token.fieldClient", "Client (client_id)")}</span>
              <span className="shortcuts-list__key">{result.clientId ?? "—"}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-scope">
              <span className="shortcuts-list__action">scope</span>
              <span className="shortcuts-list__key">{result.scope ?? "—"}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-token-type">
              <span className="shortcuts-list__action">{localize("account.token.tokenType", "Token Type")}</span>
              <span className="shortcuts-list__key">{result.tokenType ?? "—"}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-iss">
              <span className="shortcuts-list__action">{localize("account.token.fieldIss", "Issuer (iss)")}</span>
              <span className="shortcuts-list__key">{result.iss ?? "—"}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-aud">
              <span className="shortcuts-list__action">{localize("account.token.fieldAud", "Audience (aud)")}</span>
              <span className="shortcuts-list__key">{result.aud ?? "—"}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-jti">
              <span className="shortcuts-list__action">jti</span>
              <span className="shortcuts-list__key">{result.jti ?? "—"}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-iat">
              <span className="shortcuts-list__action">{localize("account.token.fieldIat", "Issued At (iat)")}</span>
              <span className="shortcuts-list__key">{formatEpoch(result.iat)}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-nbf">
              <span className="shortcuts-list__action">{localize("account.token.fieldNbf", "Not Before (nbf)")}</span>
              <span className="shortcuts-list__key">{formatEpoch(result.nbf)}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="token-introspection-row-exp">
              <span className="shortcuts-list__action">{localize("account.token.fieldExp", "Expires At (exp)")}</span>
              <span className="shortcuts-list__key">{formatEpoch(result.exp)}</span>
            </li>
          </ul>
        </div>
      )}

      {message && (
        <p
          className={`settings-msg ${message.kind === "ok" ? "settings-msg--ok" : message.kind === "warn" ? "settings-msg--warn" : "settings-msg--err"}`}
          data-testid="token-introspection-message"
          role={message.kind === "err" ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </SectionShell>
  );
}

export default TokenIntrospectionPanel;
