/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@app/nls";
import {
  casdoorStatus,
  casdoorSaveConfig,
  casdoorLogin,
  casdoorLogout,
  casdoorLoginCapabilities,
  type CasdoorSessionView,
} from "@/lib/casdoor/casdoorClient";
import { listenSafe } from "@app/platform/electron-api";
import { Skeleton } from "@app/ui-primitives";
import { ModalShell } from "./ModalShell";

export interface CasdoorSignInDialogProps {
  open: boolean;
  onClose(): void;
   
  onOpenSettings?(): void;
   
  onSessionChange?(session: CasdoorSessionView | null): void;
   
  onToast?(message: string): void;
}

interface ConfigDraft {
  issuer: string;
  clientId: string;
  redirectUri: string;
  scope: string;

  managementUrl: string;
}

const EMPTY_DRAFT: ConfigDraft = {
  issuer: "",
  clientId: "",
  redirectUri: "casdoor://localhost/callback",
  scope: "openid profile email",
  managementUrl: "",
};

function asAbsoluteHttpUrl(value: string | undefined): string | null {
  const text = (value ?? "").trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (!/^https?:$/i.test(url.protocol)) return null;
    if (url.username || url.password) return null;
    if (url.search || url.hash) return null;
    return text;
  } catch {
    return null;
  }
}

function resolveManagementUrl(issuer: string, managementUrl: string): string {
  const explicit = asAbsoluteHttpUrl(managementUrl);
  if (explicit) return explicit;
  const issuerUrl = asAbsoluteHttpUrl(issuer) ?? (() => {
    try {
      const u = new URL(issuer.trim());
      return /^https?:$/i.test(u.protocol) ? issuer.trim() : null;
    } catch {
      return null;
    }
  })();
  if (!issuerUrl) return "";
  try {
    return new URL(issuerUrl).origin;
  } catch {
    return "";
  }
}

function humanize(message: string): string {
  const raw = message.replace(/^Error:\s*/, "");
  if (/\u914d\u7f6e\u65e0\u6548|\u672a\u914d\u7f6e|not configured|configuration/i.test(raw)) {
    return raw.includes("\u914d\u7f6e\u65e0\u6548")
      ? raw
      : localize("dialogs.casdoor.notConfigured", "Enterprise identity not configured: enter issuer, client ID, and console URL to proceed.");
  }
  if (/network|ENOTFOUND|ECONNREFUSED|fetch failed|timeout/i.test(raw)) {
    return localize("dialogs.casdoor.networkError", "Cannot connect to Casdoor service. Please check your network and issuer URL.");
  }
  return raw || localize("dialogs.casdoor.signInFailed", "Sign-in failed. Please try again later.");
}

export function CasdoorSignInDialog({
  open,
  onClose,
  onOpenSettings,
  onSessionChange,
  onToast,
}: CasdoorSignInDialogProps) {
  const [session, setSession] = useState<CasdoorSessionView | null>(null);
  const [draft, setDraft] = useState<ConfigDraft>(EMPTY_DRAFT);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<"default" | "sms" | "wechat" | "save" | null>(null);
  const [message, setMessage] = useState("");
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [wechatEnabled, setWechatEnabled] = useState(false);
  const sessionRef = useRef<CasdoorSessionView | null>(null);

  const publish = useCallback(
    (next: CasdoorSessionView | null) => {
      sessionRef.current = next;
      setSession(next);
      onSessionChange?.(next);
    },
    [onSessionChange],
  );

  const refreshStatus = useCallback(async () => {
    setLoading(true);
    try {
      const status = await casdoorStatus();
      publish(status);
      setDraft({
        issuer: status.config.issuer ?? "",
        clientId: status.config.clientId ?? "",
        redirectUri: status.config.redirectUri || EMPTY_DRAFT.redirectUri,
        scope: status.config.scope || EMPTY_DRAFT.scope,
         
        managementUrl: asAbsoluteHttpUrl(status.config.managementUrl) ?? "",
      });
      if (status.config.configured) {
        try {
          const caps = await casdoorLoginCapabilities();
          setSmsEnabled(caps.sms.enabled === true);
          setWechatEnabled(caps.wechat.enabled === true);
        } catch {
          setSmsEnabled(false);
          setWechatEnabled(false);
        }
      } else {
        setSmsEnabled(false);
        setWechatEnabled(false);
      }
      return status;
    } catch (error) {
      setMessage(humanize(String(error)));
      publish(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [publish]);

  useEffect(() => {
    if (!open) return undefined;
    setMessage("");
    void refreshStatus();
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<CasdoorSessionView>("casdoor://auth", (event) => {
      if (disposed) return;
      publish(event.payload);
      if (event.payload.status === "signed_in") {
        setMessage("Signed in successfully.");
        onToast?.("Connected to enterprise account");
      }
    }).then((cleanup) => {
      if (disposed) cleanup?.();
      else unlisten = cleanup ?? undefined;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [open, refreshStatus, publish, onToast]);

  const persistConfig = useCallback(async () => {
    const patch = {
      issuer: draft.issuer.trim(),
      clientId: draft.clientId.trim(),
      redirectUri: draft.redirectUri.trim() || EMPTY_DRAFT.redirectUri,
      scope: draft.scope.trim() || EMPTY_DRAFT.scope,
      managementUrl: resolveManagementUrl(draft.issuer, draft.managementUrl),
    };
    if (!patch.issuer || !patch.clientId) {
      setMessage("Issuer and Client ID are required.");
      return null;
    }
    if (!patch.managementUrl) {
      setMessage("Issuer must be a valid http(s) URL, e.g. https://casdoor.example.com.");
      return null;
    }
    setBusy("save");
    try {
      await casdoorSaveConfig(patch);
      const status = await refreshStatus();
      return status;
    } catch (error) {
      setMessage(humanize(String(error)));
      return null;
    } finally {
      setBusy(null);
    }
  }, [draft, refreshStatus]);

  const startLogin = useCallback(
    async (provider: "default" | "sms" | "wechat") => {
      setMessage("");
      setBusy(provider);
      try {

        const current = sessionRef.current;
        if (!current?.config.configured) {
          const saved = await persistConfig();
          if (!saved?.config.configured) return;
        }
        const result = await casdoorLogin(provider);
        if (result.ok) {
          setMessage(
            provider === "sms"
              ? "Opened SMS verification in browser. Status updates automatically upon completion."
              : provider === "wechat"
                ? "Opened WeChat authorization in browser. Status updates automatically upon completion."
                : "Opened Casdoor authorization in browser. Status updates automatically upon completion.",
          );
        } else {
          setMessage(humanize(result.error));
        }
      } catch (error) {
        setMessage(humanize(String(error)));
      } finally {
        setBusy(null);
      }
    },
    [persistConfig],
  );

  const signOut = useCallback(async () => {
    setBusy("default");
    try {
      await casdoorLogout();
      publish(null);
      setMessage("Signed out successfully.");
      onToast?.("Signed out of enterprise account");
    } catch (error) {
      setMessage(humanize(String(error)));
    } finally {
      setBusy(null);
    }
  }, [publish, onToast]);

  const signedIn = session?.status === "signed_in" && Boolean(session.identity);
  const configured = session?.config.configured === true;
  const identity = session?.identity ?? null;
  const displayName =
    identity?.displayName ?? identity?.email ?? identity?.phone ?? identity?.subject ?? "Enterprise Account";

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      size="sm"
      variant="prompt"
      className="casdoor-signin"
      ariaLabel="Sign In"
    >
      <div className="monaco-dialog-box" data-testid="casdoor-signin-dialog">
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            onClick={onClose}
            aria-label={localize("common.close", "Close")}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6 L18 18" />
              <path d="M18 6 L6 18" />
            </svg>
          </button>
        </div>

        <div className="dialog-message-row">
          <div className="dialog-message-container">
            <h2 className="dialog-message">{signedIn ? displayName : "Sign in to App"}</h2>
            <div style={{ marginTop: 10 }}>
              {loading ? (
                <div className="casdoor-signin__lead" data-testid="casdoor-signin-loading" aria-busy="true">
                  <Skeleton width={168} height={13} borderRadius={4} />
                </div>
              ) : signedIn ? (
                <div className="casdoor-signin__identity" data-testid="casdoor-signin-identity">
                  <span className="casdoor-signin__avatar" aria-hidden="true">
                    {displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="casdoor-signin__identity-text">
                    <strong>{displayName}</strong>
                    <span>
                      {identity?.email ?? identity?.phone ?? "Enterprise Account Connected"}
                      {session?.provider ? ` · ${session.provider}` : ""}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="casdoor-signin__form" data-testid="casdoor-signin-form">
                  <p className="dialog-message-detail">
                    {configured
                      ? "Opens the authorization page in your browser and returns automatically."
                      : "Enter Casdoor server URL and client credentials to initiate sign-in."}
                  </p>
                  {!configured ? (
                    <>
                      <label className="casdoor-signin__field">
                        <span>Issuer</span>
                        <input
                          className="request-modal__input"
                          value={draft.issuer}
                          onChange={(e) => { setDraft((d) => ({ ...d, issuer: e.target.value })); setMessage(""); }}
                          placeholder="https://casdoor.example.com"
                          data-testid="casdoor-signin-issuer"
                        />
                      </label>
                      <label className="casdoor-signin__field">
                        <span>Client ID</span>
                        <input
                          className="request-modal__input"
                          value={draft.clientId}
                          onChange={(e) => { setDraft((d) => ({ ...d, clientId: e.target.value })); setMessage(""); }}
                          placeholder="Application Client ID"
                          data-testid="casdoor-signin-client-id"
                        />
                      </label>
                      <label className="casdoor-signin__field">
                        <span>Console URL (optional)</span>
                        <input
                          className="request-modal__input"
                          value={draft.managementUrl}
                          onChange={(e) => setDraft((d) => ({ ...d, managementUrl: e.target.value }))}
                          placeholder="Default matches issuer"
                          data-testid="casdoor-signin-management"
                        />
                      </label>
                      <label className="casdoor-signin__field">
                        <span>Redirect URI</span>
                        <input
                          className="request-modal__input"
                          value={draft.redirectUri}
                          onChange={(e) => setDraft((d) => ({ ...d, redirectUri: e.target.value }))}
                          placeholder="casdoor://localhost/callback"
                          data-testid="casdoor-signin-redirect"
                        />
                      </label>
                    </>
                  ) : null}
                </div>
              )}
              {message ? (
                <p className="casdoor-signin__message" role="status" data-testid="casdoor-signin-message">
                  {message}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
            {onOpenSettings ? (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => { onClose(); onOpenSettings(); }}
              >
                {localize("dialogs.casdoor.accountSettings", "Account Settings")}
              </button>
            ) : null}
            {signedIn ? (
              <>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={refreshStatus}
                  disabled={busy !== null}
                >
                  {localize("common.refresh", "Refresh")}
                </button>
                <button
                  type="button"
                  className="btn btn--danger"
                  onClick={signOut}
                  disabled={busy !== null}
                  data-testid="casdoor-signin-signout"
                >
                  {localize("dialogs.casdoor.signOut", "Sign Out")}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void startLogin("default")}
                  disabled={busy !== null || loading}
                  data-testid="casdoor-signin-enterprise"
                >
                  {busy === "default" ? "Opening…" : configured ? "Enterprise Sign-In" : "Save & Sign In"}
                </button>
                {smsEnabled ? (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={() => void startLogin("sms")}
                    disabled={busy !== null || loading}
                    data-testid="casdoor-signin-sms"
                  >
                    {busy === "sms" ? "Opening…" : "SMS Sign-In"}
                  </button>
                ) : null}
                {wechatEnabled ? (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={() => void startLogin("wechat")}
                    disabled={busy !== null || loading}
                    data-testid="casdoor-signin-wechat"
                  >
                    {busy === "wechat" ? "Opening…" : "WeChat Sign-In"}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
