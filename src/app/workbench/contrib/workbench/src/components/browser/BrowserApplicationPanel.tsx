/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { Clock, Cookie, Database, Eraser, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Tooltip } from "@app/ui-primitives";
import { browserRpc, type BrowserApplicationData } from "../../controller/browserController";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";

interface BrowserApplicationPanelProps {
  tabId: string;
}

export function BrowserApplicationPanel({ tabId }: BrowserApplicationPanelProps) {
  const [section, setSection] = useState<"local" | "session" | "cookies">("local");
  const [data, setData] = useState<BrowserApplicationData | null>(null);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const browserAppVersion = useLiveStatusStore((s) => s.browserAppVersion);

  const refresh = useCallback(() => {
    if (!tabId) return;
    void browserRpc.getApplicationData(tabId).then(setData).catch(() => {});
  }, [tabId]);

  useEffect(() => {
    refresh();
  }, [refresh, browserAppVersion]);

  const handleSetStorage = async () => {
    const key = newKey.trim();
    if (!key || section === "cookies") return;
    await browserRpc.mutateStorage({ kind: section, action: "set", key, value: newValue, tabId });
    setNewKey("");
    setNewValue("");
    refresh();
  };

  return (
    <div className="browser-dev-panel">
      <div className="browser-dev-panel__toolbar">
        <Tooltip content={`localStorage (${data?.localStorage.length ?? 0})`} side="top">
          <button
            type="button"
            className={`browser-icon-btn${section === "local" ? " browser-icon-btn--active" : ""}`}
            aria-label="localStorage"
            onClick={() => setSection("local")}
          >
            <Database size={12} />
          </button>
        </Tooltip>
        <Tooltip content={`sessionStorage (${data?.sessionStorage.length ?? 0})`} side="top">
          <button
            type="button"
            className={`browser-icon-btn${section === "session" ? " browser-icon-btn--active" : ""}`}
            aria-label="sessionStorage"
            onClick={() => setSection("session")}
          >
            <Clock size={12} />
          </button>
        </Tooltip>
        <Tooltip content={`Cookies (${data?.cookies.length ?? 0})`} side="top">
          <button
            type="button"
            className={`browser-icon-btn${section === "cookies" ? " browser-icon-btn--active" : ""}`}
            aria-label="Cookies"
            onClick={() => setSection("cookies")}
          >
            <Cookie size={12} />
          </button>
        </Tooltip>

        <Tooltip content="Refresh storage and cookies" side="top">
          <button type="button" className="browser-icon-btn" aria-label="Refresh storage and cookies" onClick={refresh}>
            <RefreshCw size={12} />
          </button>
        </Tooltip>

        <Tooltip content="Clear origin storage, cookies & cache" side="top">
          <button
            type="button"
            className="browser-icon-btn"
            aria-label="Clear origin site data"
            disabled={!data?.origin || !/^https?:\/\//i.test(data.origin)}
            onClick={() => {
              if (!data?.origin) return;
              void browserRpc.clearOriginData(data.origin, tabId).then(refresh).catch(() => {});
            }}
          >
            <Eraser size={12} />
          </button>
        </Tooltip>
      </div>

      {section !== "cookies" && (
        <div className="browser-app-add-row">
          <input
            type="text"
            className="browser-dev-panel__input"
            placeholder="Key"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
          />
          <input
            type="text"
            className="browser-dev-panel__input"
            placeholder="Value"
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void handleSetStorage(); }}
          />
          <Tooltip content={`Add or update ${section}Storage item`} side="top">
            <button
              type="button"
              className="browser-icon-btn browser-icon-btn--active"
              aria-label="Set storage item"
              disabled={!newKey.trim()}
              onClick={() => void handleSetStorage()}
            >
              <Plus size={12} />
            </button>
          </Tooltip>
        </div>
      )}

      <div className="browser-dev-panel__scroll">
        {section !== "cookies" ? (
          (section === "local" ? data?.localStorage : data?.sessionStorage)?.length ? (
            (section === "local" ? data!.localStorage : data!.sessionStorage).map((entry) => (
              <div key={entry.key} className="browser-drawer__list-row">
                <span className="browser-kv-key">{entry.key}</span>
                <span className="browser-kv-val">{entry.value}</span>
                <Tooltip content={`Remove ${entry.key}`} side="top">
                  <button
                    type="button"
                    className="browser-drawer__icon-btn"
                    aria-label={`Remove ${entry.key}`}
                    onClick={() => void browserRpc.mutateStorage({ kind: section, action: "remove", key: entry.key, tabId }).then(refresh)}
                  >
                    <Trash2 size={11} />
                  </button>
                </Tooltip>
              </div>
            ))
          ) : (
            <div className="browser-preview__console-empty">No {section}Storage items on this origin.</div>
          )
        ) : data?.cookies.length ? (
          data.cookies.map((c) => (
            <div key={`${c.name}-${c.domain}`} className="browser-drawer__list-row">
              <span className="browser-kv-key">{c.name}</span>
              <span className="browser-kv-val">
                {c.domain ?? ""} · {c.httpOnly ? "HttpOnly " : ""}{c.secure ? "Secure " : ""}{c.sameSite ?? ""}
              </span>
              <Tooltip content={`Delete cookie ${c.name}`} side="top">
                <button
                  type="button"
                  className="browser-drawer__icon-btn"
                  aria-label={`Delete cookie ${c.name}`}
                  onClick={() => void browserRpc.deleteCookie(c.name, undefined, tabId).then(refresh)}
                >
                  <Trash2 size={11} />
                </button>
              </Tooltip>
            </div>
          ))
        ) : (
          <div className="browser-preview__console-empty">No cookies set for this origin.</div>
        )}
      </div>
    </div>
  );
}
