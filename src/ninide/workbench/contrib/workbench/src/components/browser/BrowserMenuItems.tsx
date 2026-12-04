/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Bug,
  Camera,
  Code2,
  Copy,
  Crosshair,
  Database,
  Download,
  ExternalLink,
  EyeOff,
  FileCode2,
  History,
  Layers,
  Network,
  PanelRightClose,
  Plus,
  RotateCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Smartphone,
  Terminal,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { DropdownMenuDivider } from "@ninide/ui-primitives";
import type { BrowserProfileKind, BrowserTabState } from "../../controller/browserController";
import type { BrowserDrawerTab } from "./BrowserAddressBar";

interface BrowserMenuItemsProps {
  tab: BrowserTabState | null;
  hasLiveUrl: boolean;
  errorCount: number;
  findOpen: boolean;
  emulationOpen: boolean;
  inspectMode: boolean;
  detached: boolean;
  onCloseMenu: () => void;
  onNewProfileTab: (profile: BrowserProfileKind) => void;
  onDuplicateTab: () => void;
  onReloadOrStop: () => void;
  onToggleFind: () => void;
  onToggleDevTools: () => void;
  onToggleInspectMode: () => void;
  onToggleEmulation: () => void;
  onRunAudit: () => void;
  onScreenshot: () => void;
  onSendContextToAi: () => void;
  onSelectDrawer: (drawer: BrowserDrawerTab) => void;
  onZoom: (factor: number) => void;
  onToggleDetached: () => void;
  onOpenExternal: () => void;
  onBackToTools?: () => void;
  onClosePanel?: () => void;
}

export function BrowserMenuItems({
  tab,
  hasLiveUrl,
  errorCount,
  findOpen,
  emulationOpen,
  inspectMode,
  detached,
  onCloseMenu,
  onNewProfileTab,
  onDuplicateTab,
  onReloadOrStop,
  onToggleFind,
  onToggleDevTools,
  onToggleInspectMode,
  onToggleEmulation,
  onRunAudit,
  onScreenshot,
  onSendContextToAi,
  onSelectDrawer,
  onZoom,
  onToggleDetached,
  onOpenExternal,
  onBackToTools,
  onClosePanel,
}: BrowserMenuItemsProps) {
  const run = (fn: () => void) => () => {
    onCloseMenu();
    fn();
  };

  return (
    <>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onNewProfileTab("user"))}>
        <span className="ninide-dropdown__item-icon"><Plus size={13} /></span>
        <span className="ninide-dropdown__item-label">New Tab</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onNewProfileTab("ephemeral"))}>
        <span className="ninide-dropdown__item-icon"><EyeOff size={13} /></span>
        <span className="ninide-dropdown__item-label">New Private Tab</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(onDuplicateTab)}>
        <span className="ninide-dropdown__item-icon"><Layers size={13} /></span>
        <span className="ninide-dropdown__item-label">Duplicate Tab</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(onReloadOrStop)}>
        <span className="ninide-dropdown__item-icon"><RotateCw size={13} /></span>
        <span className="ninide-dropdown__item-label">{tab?.loading ? "Stop Loading" : "Reload Page"}</span>
        <span className="ninide-dropdown__item-shortcut">Ctrl+R</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(onToggleFind)}>
        <span className="ninide-dropdown__item-icon"><Search size={13} /></span>
        <span className="ninide-dropdown__item-label">{findOpen ? "Close Find in Page" : "Find in Page"}</span>
        <span className="ninide-dropdown__item-shortcut">Ctrl+F</span>
      </button>

      <DropdownMenuDivider />

      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(onToggleDevTools)}>
        <span className="ninide-dropdown__item-icon"><Code2 size={13} /></span>
        <span className="ninide-dropdown__item-label">{tab?.devToolsOpen ? "Close DevTools" : "Chromium DevTools"}</span>
        <span className="ninide-dropdown__item-shortcut">F12</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(onToggleInspectMode)}>
        <span className="ninide-dropdown__item-icon"><Crosshair size={13} /></span>
        <span className="ninide-dropdown__item-label">{inspectMode ? "Stop Inspecting" : "Inspect Element"}</span>
        <span className="ninide-dropdown__item-shortcut">Ctrl+Shift+C</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(onToggleEmulation)}>
        <span className="ninide-dropdown__item-icon"><Smartphone size={13} /></span>
        <span className="ninide-dropdown__item-label">{emulationOpen ? "Hide Responsive Bar" : "Responsive & Throttling"}</span>
        <span className="ninide-dropdown__item-shortcut">Ctrl+Shift+M</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(onRunAudit)}>
        <span className="ninide-dropdown__item-icon"><ShieldCheck size={13} /></span>
        <span className="ninide-dropdown__item-label">Run Project Review Audit</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(onScreenshot)}>
        <span className="ninide-dropdown__item-icon"><Camera size={13} /></span>
        <span className="ninide-dropdown__item-label">Capture Screenshot</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!hasLiveUrl} onClick={run(onSendContextToAi)}>
        <span className="ninide-dropdown__item-icon"><Send size={13} /></span>
        <span className="ninide-dropdown__item-label">Send Context to AI</span>
      </button>

      <DropdownMenuDivider />

      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("elements"))}>
        <span className="ninide-dropdown__item-icon"><FileCode2 size={13} /></span>
        <span className="ninide-dropdown__item-label">Elements &amp; CSS</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("console"))}>
        <span className="ninide-dropdown__item-icon"><Terminal size={13} /></span>
        <span className="ninide-dropdown__item-label">Console REPL</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("network"))}>
        <span className="ninide-dropdown__item-icon"><Network size={13} /></span>
        <span className="ninide-dropdown__item-label">Network Inspector</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("errors"))}>
        <span className="ninide-dropdown__item-icon"><AlertTriangle size={13} /></span>
        <span className="ninide-dropdown__item-label">Page Errors{errorCount > 0 ? ` (${errorCount})` : ""}</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("application"))}>
        <span className="ninide-dropdown__item-icon"><Database size={13} /></span>
        <span className="ninide-dropdown__item-label">Application Storage</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("audit"))}>
        <span className="ninide-dropdown__item-icon"><Activity size={13} /></span>
        <span className="ninide-dropdown__item-label">Audit Report</span>
      </button>

      <DropdownMenuDivider />

      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("bookmarks"))}>
        <span className="ninide-dropdown__item-icon"><Bookmark size={13} /></span>
        <span className="ninide-dropdown__item-label">Bookmarks</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("history"))}>
        <span className="ninide-dropdown__item-icon"><History size={13} /></span>
        <span className="ninide-dropdown__item-label">History</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("downloads"))}>
        <span className="ninide-dropdown__item-icon"><Download size={13} /></span>
        <span className="ninide-dropdown__item-label">Downloads</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(() => onSelectDrawer("settings"))}>
        <span className="ninide-dropdown__item-icon"><Settings size={13} /></span>
        <span className="ninide-dropdown__item-label">Browser Settings</span>
      </button>

      <DropdownMenuDivider />

      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(() => onZoom(Math.min(2.5, (tab?.zoomFactor ?? 1) + 0.1)))}>
        <span className="ninide-dropdown__item-icon"><ZoomIn size={13} /></span>
        <span className="ninide-dropdown__item-label">Zoom In ({Math.round((tab?.zoomFactor ?? 1) * 100)}%)</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!tab} onClick={run(() => onZoom(Math.max(0.5, (tab?.zoomFactor ?? 1) - 0.1)))}>
        <span className="ninide-dropdown__item-icon"><ZoomOut size={13} /></span>
        <span className="ninide-dropdown__item-label">Zoom Out</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(onToggleDetached)}>
        <span className="ninide-dropdown__item-icon"><Bug size={13} /></span>
        <span className="ninide-dropdown__item-label">{detached ? "Dock Back to Sidebar" : "Pop Out Window"}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="ninide-dropdown__item"
        disabled={!hasLiveUrl}
        onClick={run(() => {
          if (tab?.url) navigator.clipboard?.writeText(tab.url).catch(() => {});
        })}
      >
        <span className="ninide-dropdown__item-icon"><Copy size={13} /></span>
        <span className="ninide-dropdown__item-label">Copy URL</span>
      </button>
      <button type="button" role="menuitem" className="ninide-dropdown__item" disabled={!hasLiveUrl} onClick={run(onOpenExternal)}>
        <span className="ninide-dropdown__item-icon"><ExternalLink size={13} /></span>
        <span className="ninide-dropdown__item-label">Open External Browser</span>
      </button>

      {(onBackToTools || onClosePanel) && <DropdownMenuDivider />}
      {onBackToTools && (
        <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(onBackToTools)}>
          <span className="ninide-dropdown__item-icon"><ArrowLeft size={13} /></span>
          <span className="ninide-dropdown__item-label">Workspace Tools</span>
        </button>
      )}
      {onClosePanel && (
        <button type="button" role="menuitem" className="ninide-dropdown__item" onClick={run(onClosePanel)}>
          <span className="ninide-dropdown__item-icon"><PanelRightClose size={13} /></span>
          <span className="ninide-dropdown__item-label">Close Browser Panel</span>
        </button>
      )}
    </>
  );
}
