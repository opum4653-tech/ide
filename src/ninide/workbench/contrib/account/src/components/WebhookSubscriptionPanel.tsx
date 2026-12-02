/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { SquareCheck, RefreshCw, Save, Webhook } from "lucide-react";
import { localize } from "@ninide/nls";
import { Skeleton } from "@ninide/ui-primitives";
import {
  casdoorListWebhookSubscriptions,
  casdoorUpdateWebhookSubscriptions,
  casdoorStatus,
  CASDOOR_WEBHOOK_EVENT_TYPES,
} from "@/lib/casdoor/casdoorClient";
import type { CasdoorWebhookEventType } from "@/lib/casdoor/casdoorClient";

function SectionShell({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="settings-section">
      <h2 className="settings-section__title">{title}</h2>
      {desc && <p className="settings-section__desc">{desc}</p>}
      <div className="settings-section__body">{children}</div>
    </div>
  );
}

const EVENT_LABEL: Record<string, string> = {
  "user.add": "User Added",
  "user.update": "User Updated",
  "user.delete": "User Deleted",
  "user.add-user": "User Added to Role",
  "user.remove-user": "User Removed from Role",
  "organization.update": "Organization Updated",
  "organization.delete": "Organization Deleted",
  "group.update": "Group Updated",
  "group.delete": "Group Deleted",
  "group.add-user": "User Added to Group",
  "group.remove-user": "User Removed from Group",
  "role.update": "Role Updated",
  "role.delete": "Role Deleted",
  "permission.update": "Permission Updated",
  "permission.delete": "Permission Deleted",
};

function describeError(error: unknown): string {
  if (!error) return localize("account.common.operationFailed", "Operation failed");
  if (error instanceof Error) return error.message.replace(/^Error:\s*/, "");
  return String(error).replace(/^Error:\s*/, "");
}

export function WebhookSubscriptionPanel() {
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<CasdoorWebhookEventType>>(new Set());
  const [source, setSource] = useState<"default-all" | "explicit">("default-all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const session = await casdoorStatus().catch(() => null);
      const active = session?.tenantContext.activeTenantId ?? null;
      setTenantId(active);
      if (!active) {
        setSelected(new Set());
        return;
      }
      const snap = await casdoorListWebhookSubscriptions(active).catch((error) => {
        setMessage({ kind: "warn", text: localize("account.webhooks.loadFailed", "Failed to load subscriptions: {0}", describeError(error)) });
        return null;
      });
      if (snap) {
        setSource(snap.source);
        setSelected(new Set(snap.eventTypes));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const allChecked = useMemo(() => CASDOOR_WEBHOOK_EVENT_TYPES.every((t) => selected.has(t)), [selected]);
  const noneChecked = useMemo(() => CASDOOR_WEBHOOK_EVENT_TYPES.every((t) => !selected.has(t)), [selected]);

  const toggle = useCallback((type: CasdoorWebhookEventType) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setSelected((prev) => {
      if (prev.size === CASDOOR_WEBHOOK_EVENT_TYPES.length) return new Set();
      return new Set(CASDOOR_WEBHOOK_EVENT_TYPES);
    });
  }, []);

  const handleSave = useCallback(async () => {
    if (!tenantId) return;
    setSaving(true);
    try {
      const snap = await casdoorUpdateWebhookSubscriptions({
        tenantId,
        eventTypes: CASDOOR_WEBHOOK_EVENT_TYPES.filter((t) => selected.has(t)),
      });
      setSource(snap.source);
      setSelected(new Set(snap.eventTypes));
      setMessage({
        kind: "ok",
        text: localize(
          "account.webhooks.saved",
          "Saved {0} event subscriptions ({1})",
          snap.eventTypes.length,
          snap.source === "default-all" ? localize("account.webhooks.defaultAll", "Default all") : localize("account.webhooks.explicitList", "Explicit list"),
        ),
      });
    } catch (error) {
      setMessage({ kind: "err", text: describeError(error) });
    } finally {
      setSaving(false);
    }
  }, [tenantId, selected]);

  return (
    <SectionShell
      title={localize("account.webhooks.title", "Webhook Subscriptions")}
      desc={localize("account.webhooks.desc", "Choose which Casdoor event types the Gateway delivers for the current tenant. Incoming events are written to SIEM (syslog / webhook / CSV) and refresh frontend authorization decisions; events can be delivered manually via casdoor:webhook-deliver or forwarded automatically by the Gateway.")}
    >
      {!tenantId ? (
        <p className="settings-hint">{localize("account.webhooks.signInRequired", "Sign in and select a tenant first to manage webhook subscriptions.")}</p>
      ) : (
        <p className="settings-hint">
          {localize("account.common.currentTenant", "Current tenant")}: <strong>{tenantId}</strong> · {localize("account.webhooks.currentSource", "Current source")}: <strong>{source === "default-all" ? localize("account.webhooks.defaultAll", "Default all") : localize("account.webhooks.explicitList", "Explicit list")}</strong>
        </p>
      )}

      <div className="account-section" data-testid="webhook-subscription-section">
        <div className="account-section__header">
          <h3 className="account-section__title">
            <Webhook size={16} /> {localize("account.webhooks.eventTypes", "Event Types")}
          </h3>
          <div className="account-section__actions">
            <button className="settings-btn" onClick={toggleAll} disabled={loading || !tenantId}>
              <SquareCheck size={14} /> {allChecked ? localize("account.webhooks.deselectAll", "Deselect All") : localize("account.webhooks.selectAll", "Select All")}
            </button>
            <button className="settings-btn" onClick={reload} disabled={loading}>
              <RefreshCw size={14} /> {localize("account.common.refresh", "Refresh")}
            </button>
            <button className="settings-btn" onClick={handleSave} disabled={saving || !tenantId || noneChecked}>
              <Save size={14} /> {localize("account.common.save", "Save")}
            </button>
          </div>
        </div>
        {loading ? (
          <div className="settings-hint" role="status" aria-busy="true">
            <Skeleton count={5} height={24} />
          </div>
        ) : (
          <ul className="shortcuts-list" data-testid="webhook-subscription-list">
            {CASDOOR_WEBHOOK_EVENT_TYPES.map((type) => {
              const checked = selected.has(type);
              return (
                <li key={type} className="shortcuts-list__row">
                  <label className="shortcuts-list__row-meta" htmlFor={`webhook-event-${type}`}>
                    <span className="shortcuts-list__action">
                      <input
                        id={`webhook-event-${type}`}
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(type)}
                        data-testid={`webhook-subscription-toggle-${type}`}
                      /> {EVENT_LABEL[type] ?? type}
                    </span>
                    <span className="shortcuts-list__key">{type}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {message && (
        <p
          className={`settings-msg ${message.kind === "ok" ? "settings-msg--ok" : message.kind === "warn" ? "settings-msg--warn" : "settings-msg--err"}`}
          data-testid="webhook-subscription-message"
          role={message.kind === "err" ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </SectionShell>
  );
}

export default WebhookSubscriptionPanel;
