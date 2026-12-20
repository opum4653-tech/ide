/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@app/nls";
import { Select } from "@app/ui-primitives";
import {
  listAllNotifyChannels,
  registerNotifyChannel,
  unregisterNotifyChannel,
  dispatchNotification,
  type NotifyChannel,
  type ChannelKind,
} from "@/lib/notify/notifyChannels";
import { invoke } from "@app/platform/electron-api";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";

const KIND_LABELS: Record<ChannelKind, string> = {
  "slack-webhook": "Slack",
  "discord-webhook": "Discord",
  "generic-webhook": "Webhook",
  desktop: "Desktop Notifications",
};

export function NotifyChannelsPanel({ onToast }: { onToast?: (msg: string) => void }) {
  const [channels, setChannels] = useState<NotifyChannel[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
   
  const [newKind, setNewKind] = useState<ChannelKind>("slack-webhook");
  const [newLabel, setNewLabel] = useState("");
  const [newEndpoint, setNewEndpoint] = useState("");
  const notifyChannelsVersion = useLiveStatusStore((s) => s.notifyChannelsVersion);

  useEffect(() => {
    setChannels(listAllNotifyChannels());
    void invoke<NotifyChannel[]>("notify-channels:list").then((stored) => {
      stored.forEach((channel) => registerNotifyChannel(channel));
      setChannels(listAllNotifyChannels());
    }).catch(() => undefined);
  }, [refreshKey, notifyChannelsVersion]);

  const persist = (next: NotifyChannel[]) => {
    void invoke("notify-channels:save", { channels: next }).catch(() => onToast?.(localize("notify.persistFailed", "Notification channels updated, but Electron persistence failed")));
  };

  const add = () => {
    const id = `ch_${Date.now()}`;
    const label = newLabel.trim() || KIND_LABELS[newKind];
    registerNotifyChannel({
      id,
      label,
      kind: newKind,
      endpoint: newEndpoint.trim() || undefined,
      enabled: true,
    });
    setNewLabel("");
    setNewEndpoint("");
    setRefreshKey((k) => k + 1);
    persist([...channels.filter((channel) => channel.id !== id), { id, label, kind: newKind, endpoint: newEndpoint.trim() || undefined, enabled: true }]);
    onToast?.(localize("notify.added", "Added channel {0}", label));
  };

  const remove = (id: string) => {
    unregisterNotifyChannel(id);
    setRefreshKey((k) => k + 1);
    persist(channels.filter((channel) => channel.id !== id));
    onToast?.(localize("notify.removed", "Channel removed"));
  };

  const toggle = (id: string) => {
     
    const ch = channels.find((c) => c.id === id);
    if (!ch) return;
    unregisterNotifyChannel(id);
    registerNotifyChannel({ ...ch, enabled: !ch.enabled });
    setRefreshKey((k) => k + 1);
    persist(channels.map((channel) => channel.id === id ? { ...channel, enabled: !channel.enabled } : channel));
  };

  const testSend = async (id: string) => {
    const res = await dispatchNotification({ title: localize("notify.testTitle", "Test Notification"), body: localize("notify.testBody", "Test message from App"), level: "info" });
    const hit = res.find((r) => r.id === id);
    onToast?.(hit?.ok ? localize("notify.testSent", "Test notification sent") : localize("notify.testFailed", "Send failed (check endpoint)"));
  };

  return (
    <div className="notify-panel" role="region" aria-label={localize("notify.title", "Notification Channels")}>
      <div className="notify-panel__head">
        <span className="notify-panel__title">{localize("notify.title", "Notification Channels")}</span>
        <span className="notify-panel__hint">{localize("notify.hint", "Forward agent notifications to external channels (Slack / Discord / Webhook / Email / Desktop)")}</span>
      </div>

      {null}
      {channels.length > 0 ? (
        <ul className="notify-panel__list">
          {channels.map((ch) => (
            <li key={ch.id} className={"notify-panel__row" + (ch.enabled ? "" : " disabled")}>
              <span className="notify-panel__row-kind">{KIND_LABELS[ch.kind]}</span>
              <span className="notify-panel__row-label">{ch.label}</span>
              {ch.endpoint && <span className="notify-panel__row-endpoint" title={ch.endpoint}>{ch.endpoint.slice(0, 40)}{ch.endpoint.length > 40 ? "…" : ""}</span>}
              <div className="notify-panel__row-actions">
                <button type="button" className="notify-panel__btn" onClick={() => toggle(ch.id)} title={ch.enabled ? localize("common.disable", "Disable") : localize("common.enable", "Enable")}>
                  <span className={ch.enabled ? "notify-dot notify-dot--on" : "notify-dot"} />
                </button>
                <button type="button" className="notify-panel__btn" onClick={() => void testSend(ch.id)} disabled={!ch.enabled} title={localize("notify.testSend", "Send test notification")}>
                  {localize("notify.testBtn", "Test")}
                </button>
                <button type="button" className="notify-panel__btn notify-panel__btn--danger" onClick={() => remove(ch.id)} title={localize("common.remove", "Remove")}>
                  ×
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="notify-panel__empty">{localize("notify.empty", "No notification channels configured")}</div>
      )}

      {null}
      <div className="notify-panel__add">
        <Select
          aria-label="Channel kind"
          value={newKind}
          onValueChange={(val) => setNewKind(val as ChannelKind)}
          align="left"
        >
          {Object.entries(KIND_LABELS).map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </Select>
        <input
          type="text"
          placeholder={localize("notify.displayNamePlaceholder", "Display name (optional)")}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
        />
        <input
          type="text"
          placeholder={newKind === "desktop" ? "(Desktop notifications do not require an endpoint)" : "Webhook URL"}
          value={newEndpoint}
          onChange={(e) => setNewEndpoint(e.target.value)}
          disabled={newKind === "desktop"}
        />
        <button type="button" className="notify-panel__add-btn" onClick={add}>
          + Add
        </button>
      </div>
    </div>
  );
}
