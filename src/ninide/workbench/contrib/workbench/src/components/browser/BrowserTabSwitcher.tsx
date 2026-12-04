/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EyeOff, Globe, Pin, Plus, User, Volume2, VolumeX, X } from "lucide-react";
import { Tooltip } from "@ninide/ui-primitives";
import type { BrowserProfileKind, BrowserTabState } from "../../controller/browserController";

interface BrowserTabSwitcherProps {
  tabs: readonly BrowserTabState[];
  activeTabId: string | null;
  onSelect: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onNewTab: (profile: BrowserProfileKind) => void;
  onTogglePin: (tabId: string) => void;
  onToggleMute: (tabId: string) => void;
}

export function BrowserTabSwitcher({
  tabs,
  activeTabId,
  onSelect,
  onClose,
  onNewTab,
  onTogglePin,
  onToggleMute,
}: BrowserTabSwitcherProps) {
  const userTabs = tabs.filter((t) => t.profile !== "agent");

  return (
    <div className="browser-dev-panel">
      <div className="browser-dev-panel__toolbar">
        <Tooltip content="New tab" side="top">
          <button type="button" className="browser-icon-btn" aria-label="New tab" onClick={() => onNewTab("user")}>
            <Plus size={13} strokeWidth={1.8} />
          </button>
        </Tooltip>
        <Tooltip content="New private tab" side="top">
          <button type="button" className="browser-icon-btn" aria-label="New private tab" onClick={() => onNewTab("ephemeral")}>
            <EyeOff size={13} strokeWidth={1.8} />
          </button>
        </Tooltip>
      </div>

      <div className="browser-dev-panel__scroll">
        {userTabs.length === 0 ? (
          <div className="browser-preview__console-empty">No user tabs open.</div>
        ) : (
          userTabs.map((tab) => {
            const isActive = tab.tabId === activeTabId;
            return (
              <div
                key={tab.tabId}
                className={`browser-drawer__list-row${isActive ? " browser-tab-switcher__row--active" : ""}`}
              >
                <button
                  type="button"
                  className="browser-drawer__link browser-tab-switcher__link"
                  onClick={() => onSelect(tab.tabId)}
                >
                  <span className="browser-tab-switcher__title">
                    {tab.profile === "ephemeral" ? (
                      <EyeOff size={12} strokeWidth={1.8} aria-hidden="true" />
                    ) : tab.url && tab.url !== "about:blank" ? (
                      <Globe size={12} strokeWidth={1.8} aria-hidden="true" />
                    ) : (
                      <User size={12} strokeWidth={1.8} aria-hidden="true" />
                    )}
                    <span>{tab.loading ? "Loading..." : tab.title || "New Tab"}</span>
                  </span>
                  <small>{tab.url || "about:blank"}</small>
                </button>

                <div className="browser-drawer__actions">
                  {(tab.audible || tab.muted) && (
                    <Tooltip content={tab.muted ? "Unmute tab" : "Mute tab"} side="top">
                      <button
                        type="button"
                        className="browser-drawer__icon-btn"
                        aria-label={tab.muted ? "Unmute tab" : "Mute tab"}
                        onClick={() => onToggleMute(tab.tabId)}
                      >
                        {tab.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                      </button>
                    </Tooltip>
                  )}
                  <Tooltip content={tab.pinned ? "Unpin tab" : "Pin tab"} side="top">
                    <button
                      type="button"
                      className={`browser-drawer__icon-btn${tab.pinned ? " browser-drawer__icon-btn--active" : ""}`}
                      aria-label={tab.pinned ? "Unpin tab" : "Pin tab"}
                      onClick={() => onTogglePin(tab.tabId)}
                    >
                      <Pin size={12} />
                    </button>
                  </Tooltip>
                  {!tab.pinned && (
                    <Tooltip content="Close tab" side="top">
                      <button
                        type="button"
                        className="browser-drawer__icon-btn"
                        aria-label={`Close ${tab.title || "tab"}`}
                        onClick={() => onClose(tab.tabId)}
                      >
                        <X size={12} />
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
