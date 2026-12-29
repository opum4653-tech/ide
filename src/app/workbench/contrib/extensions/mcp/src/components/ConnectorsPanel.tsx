/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { Server, ShieldCheck, Trash2 } from "lucide-react";
import { Button, RefreshButton, SkeletonCardGrid, WorkbenchWatermark } from "@app/primitives";
import { confirm } from "@app/platform/electronApi";
import {
  mcpAuthTrigger,
  mcpDelete,
  mcpList,
  mcpToggle,
} from "@app/contract/ninsorAgentClient";
import type { McpServerEntry } from "@app/sharedTypes";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import styles from "./CustomizePage.module.css";

export interface ConnectorsPanelProps {
  sessionId?: string;
  searchQuery?: string;
  onBrowseDiscover?: () => void;
  onToast?: (msg: string) => void;
}

export function ConnectorsPanel({
  sessionId,
  searchQuery = "",
  onBrowseDiscover,
  onToast,
}: ConnectorsPanelProps) {
  const [mcpServers, setMcpServers] = useState<McpServerEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const mcpVersion = useLiveStatusStore((s) => s.mcpVersion);

  const loadMcp = useCallback(async () => {
    setLoading(true);
    try {
      const list = await mcpList(sessionId);
      setMcpServers(Array.isArray(list) ? list : []);
    } catch (err) {
      onToast?.(`Failed to load connectors: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [onToast, sessionId]);

  useEffect(() => {
    void loadMcp();
  }, [loadMcp, mcpVersion]);

  const handleToggle = async (srv: McpServerEntry) => {
    setBusy(srv.name);
    try {
      await mcpToggle(sessionId ?? "global", srv.name, !srv.enabled);
      await loadMcp();
    } catch (err) {
      onToast?.(`Toggle failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleAuth = async (srv: McpServerEntry) => {
    setBusy(srv.name);
    try {
      const res = await mcpAuthTrigger(sessionId ?? "global", srv.name);
      if (res.status === "authenticated") {
        onToast?.(`Authorized ${srv.name}`);
      } else {
        onToast?.(res.error || `Authorization status: ${res.status}`);
      }
      await loadMcp();
    } catch (err) {
      onToast?.(`Authorization failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (srv: McpServerEntry) => {
    if (!await confirm(`Remove connector "${srv.name}"?`, { tone: "danger" })) return;
    setBusy(srv.name);
    try {
      await mcpDelete(sessionId ?? "global", srv.name);
      await loadMcp();
    } catch (err) {
      onToast?.(`Remove failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const queryKey = searchQuery.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!queryKey) return mcpServers;
    return mcpServers.filter(
      (srv) =>
        srv.name.toLowerCase().includes(queryKey) ||
        (srv.source ?? "").toLowerCase().includes(queryKey) ||
        (srv.runtimeStatus ?? "").toLowerCase().includes(queryKey),
    );
  }, [mcpServers, queryKey]);

  return (
    <div className={styles.sectionBlock} data-testid="customize-connectors-panel">
      <div className={styles.sectionToolbar}>
        <span className={styles.sectionHeadingLabel}>Connected</span>
        <RefreshButton
          variant="ghost"
          size="sm"
          iconSize={13}
          onRefresh={loadMcp}
          loading={loading}
          disabled={loading}
        >
          Refresh
        </RefreshButton>
      </div>

      {loading ? (
        <SkeletonCardGrid variant="feature" columns={2} count={4} label="Loading connectors" />
      ) : filtered.length === 0 ? (
        <div className={styles.emptyState}>
          <WorkbenchWatermark
            surface="panel"
            compact
            title={queryKey ? "No matching connectors found" : "No MCP servers configured"}
            subtitle={
              queryKey
                ? "Try a different search term."
                : "Add an app or MCP server from Discover to connect tools automatically."
            }
            action={
              !queryKey && onBrowseDiscover ? (
                <Button type="button" variant="secondary" size="sm" onClick={onBrowseDiscover}>
                  Browse Discover
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className={styles.itemGrid}>
          {filtered.map((srv) => (
            <div key={srv.name} className={styles.itemRow}>
              <div className={styles.itemIcon} aria-hidden="true">
                <Server size={18} strokeWidth={1.75} />
              </div>
              <div className={styles.itemBody}>
                <div className={styles.itemTitle}>{srv.name}</div>
                <div className={styles.itemDesc}>
                  {srv.source ? `Source: ${srv.source}` : "Configured"}
                  {typeof srv.toolCount === "number" ? ` · ${srv.toolCount} tools` : ""}
                  {srv.runtimeStatus ? ` · ${srv.runtimeStatus}` : ""}
                </div>
              </div>
              <div className={styles.itemActions}>
                <button
                  type="button"
                  className={styles.iconActionBtn}
                  disabled={busy === srv.name}
                  onClick={() => void handleAuth(srv)}
                  aria-label={`Authorize ${srv.name}`}
                  title="Connect / Authorize OAuth"
                >
                  <ShieldCheck size={15} strokeWidth={1.75} />
                </button>
                <Button
                  type="button"
                  variant={srv.enabled ? "primary" : "secondary"}
                  size="sm"
                  disabled={busy === srv.name}
                  onClick={() => void handleToggle(srv)}
                >
                  {srv.enabled ? "On" : "Off"}
                </Button>
                <button
                  type="button"
                  className={`${styles.iconActionBtn} ${styles.iconActionBtnDanger}`}
                  disabled={busy === srv.name}
                  onClick={() => void handleDelete(srv)}
                  aria-label={`Remove ${srv.name}`}
                  title="Remove connector"
                >
                  <Trash2 size={15} strokeWidth={1.75} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
