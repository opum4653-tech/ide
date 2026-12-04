/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState, type RefObject } from "react";
import { Bookmark, Home, Lock, MoreVertical, ShieldAlert, ShieldCheck, Square } from "lucide-react";
import { DropdownMenu, Tooltip } from "@ninide/ui-primitives";
import { ChevronLeftIcon, ChevronRightIcon, RefreshCwIcon } from "@ninide/ui-primitives/icons";
import type { BrowserProfileKind, BrowserTabState } from "../../controller/browserController";
import { ScrollableMenu } from "../pickers/ScrollableMenu";
import { BrowserMenuItems } from "./BrowserMenuItems";

export type BrowserDrawerTab =
  | "tabs"
  | "elements"
  | "console"
  | "network"
  | "errors"
  | "application"
  | "audit"
  | "bookmarks"
  | "history"
  | "downloads"
  | "settings"
  | null;

interface BrowserAddressBarProps {
  tab: BrowserTabState | null;
  tabCount: number;
  input: string;
  addressInputRef?: RefObject<HTMLInputElement>;
  onInputChange: (val: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  onForward: () => void;
  onReloadOrStop: () => void;
  onHome: () => void;
  bookmarked: boolean;
  onToggleBookmark: () => void;
  errorCount: number;
  drawerTab: BrowserDrawerTab;
  onSelectDrawer: (drawer: BrowserDrawerTab) => void;
  findOpen: boolean;
  onToggleFind: () => void;
  emulationOpen: boolean;
  onToggleEmulation: () => void;
  inspectMode: boolean;
  onToggleInspectMode: () => void;
  onScreenshot: () => void;
  onToggleDevTools: () => void;
  onRunAudit: () => void;
  detached: boolean;
  onToggleDetached: () => void;
  onDuplicateTab: () => void;
  onZoom: (factor: number) => void;
  onNewProfileTab: (profile: BrowserProfileKind) => void;
  onSendContextToAi: () => void;
  onOpenExternal: () => void;
  onBackToTools?: () => void;
  onClosePanel?: () => void;
}

export function BrowserAddressBar({
  tab,
  tabCount,
  input,
  addressInputRef,
  onInputChange,
  onSubmit,
  onBack,
  onForward,
  onReloadOrStop,
  onHome,
  bookmarked,
  onToggleBookmark,
  errorCount,
  drawerTab,
  onSelectDrawer,
  findOpen,
  onToggleFind,
  emulationOpen,
  onToggleEmulation,
  inspectMode,
  onToggleInspectMode,
  onScreenshot,
  onToggleDevTools,
  onRunAudit,
  detached,
  onToggleDetached,
  onDuplicateTab,
  onZoom,
  onNewProfileTab,
  onSendContextToAi,
  onOpenExternal,
  onBackToTools,
  onClosePanel,
}: BrowserAddressBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const securityIcon = !tab?.url || tab.url === "about:blank" ? (
    <Lock size={12} />
  ) : tab.isSecure ? (
    <ShieldCheck size={12} />
  ) : (
    <ShieldAlert size={12} />
  );

  const hasLiveUrl = Boolean(tab?.url && tab.url !== "about:blank");

  return (
    <div className="browser-preview__toolbar">
      <Tooltip content="Back" side="top">
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={onBack}
          disabled={!tab?.canGoBack}
          aria-label="Back"
        >
          <ChevronLeftIcon size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Tooltip>

      <Tooltip content="Forward" side="top">
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={onForward}
          disabled={!tab?.canGoForward}
          aria-label="Forward"
        >
          <ChevronRightIcon size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Tooltip>

      <Tooltip content="Home" side="top">
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={onHome}
          aria-label="Home"
        >
          <Home size={13} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Tooltip>

      <div className="browser-omnibox browser-omnibox--pill">
        <span className="browser-omnibox__security">{securityIcon}</span>
        <input
          ref={addressInputRef}
          type="text"
          className="browser-omnibox__input"
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onSubmit();
            }
          }}
          placeholder="Search or enter URL"
          aria-label="Browser address bar"
        />
        {hasLiveUrl && (
          <Tooltip content={bookmarked ? "Remove bookmark" : "Bookmark this page"} side="top">
            <button
              type="button"
              className={`browser-omnibox__star${bookmarked ? " browser-omnibox__star--active" : ""}`}
              onClick={onToggleBookmark}
              aria-label={bookmarked ? "Remove bookmark" : "Bookmark this page"}
            >
              <Bookmark size={12} strokeWidth={1.8} fill={bookmarked ? "currentColor" : "none"} />
            </button>
          </Tooltip>
        )}
        <Tooltip content={tab?.loading ? "Stop loading" : "Reload page"} side="top">
          <button
            type="button"
            className="browser-omnibox__star"
            onClick={onReloadOrStop}
            disabled={!tab}
            aria-label={tab?.loading ? "Stop loading" : "Reload page"}
          >
            {tab?.loading ? (
              <Square size={10} fill="currentColor" aria-hidden="true" />
            ) : (
              <RefreshCwIcon size={12} strokeWidth={1.8} aria-hidden="true" />
            )}
          </button>
        </Tooltip>
      </div>

      <Tooltip content={`${tabCount} open tab${tabCount === 1 ? "" : "s"}`} side="top">
        <button
          type="button"
          className={`browser-preview__nav-btn${drawerTab === "tabs" ? " browser-preview__nav-btn--active" : ""}`}
          aria-label={`Tabs (${tabCount})`}
          onClick={() => onSelectDrawer(drawerTab === "tabs" ? null : "tabs")}
        >
          <span className="browser-tab-count-badge" aria-hidden="true">
            {tabCount > 99 ? "99+" : tabCount}
          </span>
        </button>
      </Tooltip>

      <DropdownMenu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        onClose={() => setMenuOpen(false)}
        preferredPosition="below"
        align="right"
        maxHeight={340}
        role="menu"
        ariaLabel="Browser menu"
        className="ninide-dropdown--scrollable"
        trigger={
          <button
            type="button"
            className="browser-preview__nav-btn"
            aria-label="Browser menu"
          >
            <MoreVertical size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        }
      >
        <ScrollableMenu maxHeight={328} depsKey={menuOpen}>
          <BrowserMenuItems
            tab={tab}
            hasLiveUrl={hasLiveUrl}
            errorCount={errorCount}
            findOpen={findOpen}
            emulationOpen={emulationOpen}
            inspectMode={inspectMode}
            detached={detached}
            onCloseMenu={() => setMenuOpen(false)}
            onNewProfileTab={onNewProfileTab}
            onDuplicateTab={onDuplicateTab}
            onReloadOrStop={onReloadOrStop}
            onToggleFind={onToggleFind}
            onToggleDevTools={onToggleDevTools}
            onToggleInspectMode={onToggleInspectMode}
            onToggleEmulation={onToggleEmulation}
            onRunAudit={onRunAudit}
            onScreenshot={onScreenshot}
            onSendContextToAi={onSendContextToAi}
            onSelectDrawer={onSelectDrawer}
            onZoom={onZoom}
            onToggleDetached={onToggleDetached}
            onOpenExternal={onOpenExternal}
            onBackToTools={onBackToTools}
            onClosePanel={onClosePanel}
          />
        </ScrollableMenu>
      </DropdownMenu>
    </div>
  );
}
