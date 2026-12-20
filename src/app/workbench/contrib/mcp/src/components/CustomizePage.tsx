/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, MoreHorizontal, PlusCircle, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuDivider, Skeleton } from "@app/ui-primitives";
import { confirm } from "@app/platform/electron-api";
import {
  mcpAuthTrigger,
  mcpDelete,
  mcpList,
  mcpToggle,
} from "@app/ui-contract/pi-client";
import type { McpServerEntry } from "@app/shared-types";
import { MarketplacePanel } from "./MarketplacePanel";
import { PluginsPanel } from "./PluginsPanel";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";
import styles from "./CustomizePage.module.css";

export type CustomizeTab = "marketplace" | "installed" | "mcp";

const CUSTOMIZE_SECTIONS: ReadonlyArray<{ id: CustomizeTab; label: string }> = [
  { id: "marketplace", label: "Marketplace" },
  { id: "installed", label: "Installed Plugins" },
  { id: "mcp", label: "MCP Servers" },
];

export interface CustomizePageProps {
  sessionId?: string;
  initialTab?: CustomizeTab;
  onToast?: (msg: string) => void;
}

export function CustomizePage({ sessionId, initialTab = "marketplace", onToast }: CustomizePageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [panelWidth, setPanelWidth] = useState(900);
  const [tab, setTab] = useState<CustomizeTab>(initialTab);
  const [menuOpen, setMenuOpen] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [addSourceNonce, setAddSourceNonce] = useState(0);
  const [mcpServers, setMcpServers] = useState<McpServerEntry[]>([]);
  const [mcpLoading, setMcpLoading] = useState(false);
  const [mcpBusy, setMcpBusy] = useState<string | null>(null);
  const mcpVersion = useLiveStatusStore((s) => s.mcpVersion);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const updateWidth = () => setPanelWidth(el.clientWidth || 900);
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const showAddSourceAction = panelWidth >= 690;
  const showRefreshAction = panelWidth >= 580;
  const showSourceFilter = panelWidth >= 460;

  const loadMcp = useCallback(async () => {
    setMcpLoading(true);
    try {
      const list = await mcpList(sessionId);
      setMcpServers(Array.isArray(list) ? list : []);
    } catch (err) {
      onToast?.(`Failed to load MCP servers: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMcpLoading(false);
    }
  }, [onToast, sessionId]);

  useEffect(() => {
    if (tab === "mcp") {
      void loadMcp();
    }
  }, [loadMcp, tab, mcpVersion]);

  const handleToggleMcp = async (srv: McpServerEntry) => {
    setMcpBusy(srv.name);
    try {
      await mcpToggle(sessionId ?? "global", srv.name, !srv.enabled);
      await loadMcp();
    } catch (err) {
      onToast?.(`MCP toggle failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMcpBusy(null);
    }
  };

  const handleAuthMcp = async (srv: McpServerEntry) => {
    setMcpBusy(srv.name);
    try {
      const res = await mcpAuthTrigger(sessionId ?? "global", srv.name);
      if (res.status === "authenticated") {
        onToast?.(`Authorized ${srv.name}`);
      } else {
        onToast?.(res.error || `Authorization status: ${res.status}`);
      }
      await loadMcp();
    } catch (err) {
      onToast?.(`MCP authorization failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMcpBusy(null);
    }
  };

  const handleDeleteMcp = async (srv: McpServerEntry) => {
    if (!await confirm(`Remove MCP server "${srv.name}"?`, { tone: "danger" })) return;
    setMcpBusy(srv.name);
    try {
      await mcpDelete(sessionId ?? "global", srv.name);
      await loadMcp();
    } catch (err) {
      onToast?.(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMcpBusy(null);
    }
  };

  const activeLabel = CUSTOMIZE_SECTIONS.find((s) => s.id === tab)?.label ?? "Marketplace";

  return (
    <div ref={rootRef} className={styles.root} data-testid="customize-page">
      <div className={styles.header}>
        <div className={styles.titleRow}>
          <div className="settings-section">
            <h2 className="settings-section__title">Customize</h2>
          </div>
          <span className={styles.sectionBadge}>· {activeLabel}</span>
        </div>
        <DropdownMenu
          open={menuOpen}
          onOpenChange={setMenuOpen}
          onClose={() => setMenuOpen(false)}
          preferredPosition="below"
          align="right"
          role="menu"
          ariaLabel="Customize sections"
          trigger={
            <button
              type="button"
              className={styles.menuBtn}
              aria-label="Customize sections menu"
              title="Switch Customize section"
              data-testid="customize-sections-menu"
            >
              <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          }
        >
          {CUSTOMIZE_SECTIONS.map((section) => {
            const active = tab === section.id;
            return (
              <button
                key={section.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`app-dropdown__item ${active ? "app-dropdown__item--active" : ""}`}
                onClick={() => {
                  setTab(section.id);
                  setMenuOpen(false);
                }}
              >
                <span className="app-dropdown__item-icon" aria-hidden="true">
                  {active ? <Check size={13} strokeWidth={2} /> : null}
                </span>
                <span className="app-dropdown__item-label">{section.label}</span>
              </button>
            );
          })}
          {tab === "marketplace" && (!showRefreshAction || !showAddSourceAction) && (
            <>
              <DropdownMenuDivider />
              {!showRefreshAction && (
                <button
                  type="button"
                  role="menuitem"
                  className="app-dropdown__item"
                  onClick={() => {
                    setRefreshNonce((n) => n + 1);
                    setMenuOpen(false);
                  }}
                >
                  <span className="app-dropdown__item-icon" aria-hidden="true">
                    <RefreshCw size={13} />
                  </span>
                  <span className="app-dropdown__item-label">Refresh Sources</span>
                </button>
              )}
              {!showAddSourceAction && (
                <button
                  type="button"
                  role="menuitem"
                  className="app-dropdown__item"
                  onClick={() => {
                    setAddSourceNonce((n) => n + 1);
                    setMenuOpen(false);
                  }}
                >
                  <span className="app-dropdown__item-icon" aria-hidden="true">
                    <PlusCircle size={13} />
                  </span>
                  <span className="app-dropdown__item-label">Add Source</span>
                </button>
              )}
            </>
          )}
        </DropdownMenu>
      </div>

      <div className={styles.content}>
        {tab === "marketplace" && (
          <MarketplacePanel
            sessionId={sessionId}
            embedded
            showSourceFilter={showSourceFilter}
            showRefreshAction={showRefreshAction}
            showAddSourceAction={showAddSourceAction}
            refreshSignal={refreshNonce}
            addSourceSignal={addSourceNonce}
            onToast={onToast}
          />
        )}
        {tab === "installed" && <PluginsPanel sessionId={sessionId} embedded onToast={onToast} />}
        {tab === "mcp" && (
          <div className="settings-section">
            <h3 className="settings-group-heading">Configured &amp; Plugin MCP Servers</h3>
            <div style={{ marginBottom: 10 }}>
              <Button type="button" variant="secondary" size="sm" leadingIcon={<RefreshCw size={13} />} onClick={() => void loadMcp()} disabled={mcpLoading}>
                Refresh
              </Button>
            </div>
            {mcpLoading ? (
              <Skeleton count={3} height={48} />
            ) : mcpServers.length === 0 ? (
              <div className={styles.mcpRow}>
                <div className={styles.mcpMeta}>
                  <span className={styles.mcpName}>No MCP servers configured</span>
                  <span className={styles.mcpDetail}>
                    Install an MCP plugin from the Marketplace tab to connect tools automatically.
                  </span>
                </div>
              </div>
            ) : (
              <div className={styles.mcpList}>
                {mcpServers.map((srv) => (
                  <div key={srv.name} className={styles.mcpRow}>
                    <div className={styles.mcpMeta}>
                      <span className={styles.mcpName}>{srv.name}</span>
                      <span className={styles.mcpDetail}>
                        {srv.source ? `Source: ${srv.source}` : "Configured"}
                        {typeof srv.toolCount === "number" ? ` · ${srv.toolCount} tools` : ""}
                        {srv.runtimeStatus ? ` · ${srv.runtimeStatus}` : ""}
                      </span>
                    </div>
                    <div className={styles.mcpActions}>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={mcpBusy === srv.name}
                        onClick={() => void handleAuthMcp(srv)}
                        title="Connect / Authorize OAuth"
                      >
                        <ShieldCheck size={13} />
                        Authorize
                      </Button>
                      <Button
                        type="button"
                        variant={srv.enabled ? "primary" : "secondary"}
                        size="sm"
                        disabled={mcpBusy === srv.name}
                        onClick={() => void handleToggleMcp(srv)}
                      >
                        {srv.enabled ? "Enabled" : "Disabled"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={mcpBusy === srv.name}
                        onClick={() => void handleDeleteMcp(srv)}
                        aria-label={`Remove ${srv.name}`}
                        title="Remove MCP server"
                      >
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
