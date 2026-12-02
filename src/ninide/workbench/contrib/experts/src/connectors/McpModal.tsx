/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import { Skeleton } from "@ninide/ui-primitives";
import {
  XCloseIcon, SearchIcon, ConfigureIcon, McpIcon, OpenExternalIcon, DeleteIcon,
} from "@ninide/ui-primitives/icons";
import { mcpConfigRead, mcpDelete, mcpList, mcpToggle, mcpUpsert } from "@ninide/ui-contract/pi-client";
import { confirm, invoke } from "@ninide/platform/electron-api";
import { ensureSession } from "@/lib/agent/ensureSession";
import { useSessionStore } from "@ninide/ui-state/session-store";
import type { McpServerEntry } from "@ninide/shared-types";
import { McpConfigEditor } from "./McpConfigEditor";

const EMAIL_PROFILES = [
  ["", "Auto Detect"],
  ["qq-agent-mail", "QQ / Agent Mail"],
  ["gmail", "Gmail / Google Workspace"],
  ["outlook", "Outlook / Microsoft 365"],
  ["imap-smtp", "IMAP / SMTP"],
  ["jmap", "JMAP / Fastmail"],
] as const;

export function McpModal({
  onClose, onToast, initialEditing = false,
}: {
  onClose: () => void;
  onToast?: (m: string) => void;
   
  initialEditing?: boolean;
}) {
  const [editing, setEditing] = useState(initialEditing);
  const [servers, setServers] = useState<McpServerEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [updatingProfile, setUpdatingProfile] = useState<string | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try { setServers(await mcpList(useSessionStore.getState().sessionId ?? undefined)); }
    catch (e) { onToast?.(localize("experts.mcp.loadFailed", "Failed to load MCP servers: {0}", String(e).replace(/^Error:\s*/, ""))); }
    finally { setLoading(false); }
  }, [onToast]);

  useEffect(() => { reload(); }, [reload]);

  const filtered = servers.filter((s) =>
    s.name.toLowerCase().includes(search.trim().toLowerCase()));

  const handleToggle = async (s: McpServerEntry, enabled: boolean) => {
    try { await mcpToggle(await ensureSession(), s.name, enabled); reload(); }
    catch (e) { onToast?.(localize("experts.mcp.toggleFailed", "Toggle failed: {0}", String(e).replace(/^Error:\s*/, ""))); }
  };
  const handleDelete = async (s: McpServerEntry) => {
    if (!await confirm(localize("experts.mcp.deleteConfirm", "Delete MCP server \"{0}\"?", s.name), { tone: "danger" })) return;
    try { await mcpDelete(await ensureSession(), s.name); onToast?.(localize("common.deleted", "Deleted")); reload(); }
    catch (e) { onToast?.(localize("experts.mcp.deleteFailed", "Delete failed: {0}", String(e).replace(/^Error:\s*/, ""))); }
  };
  const handleEmailProfile = async (server: McpServerEntry, profile: string) => {
    setUpdatingProfile(server.name);
    try {
      const config = await mcpConfigRead();
      const parsed = JSON.parse(config.content || "{\"mcpServers\":{}}") as { mcpServers?: Record<string, Record<string, unknown>> };
      const entry = parsed.mcpServers?.[server.name];
      if (!entry) throw new Error(localize("experts.mcp.notFound", "Configuration for MCP server \"{0}\" not found", server.name));
      if (profile) entry.emailProfile = profile;
      else delete entry.emailProfile;
      await mcpUpsert(await ensureSession(), { name: server.name, transport: server.transport ?? "stdio", target: server.target ?? "", ...entry } as Parameters<typeof mcpUpsert>[1]);
      onToast?.(profile ? localize("experts.mcp.profileSet", "Set \"{0}\" to {1}", server.name, EMAIL_PROFILES.find(([value]) => value === profile)?.[1] ?? profile) : localize("experts.mcp.profileAuto", "Set \"{0}\" to Auto Detect", server.name));
      await reload();
    } catch (e) { onToast?.(localize("experts.mcp.profileSaveFailed", "Failed to save email profile: {0}", String(e).replace(/^Error:\s*/, ""))); }
    finally { setUpdatingProfile(null); }
  };

  return (
    <div className="modal-overlay mcp-overlay" ref={overlayRef} role="presentation"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}>
      <div className="mcp-modal">
        <div className="mcp-modal-head">
          <div className="mcp-modal-titlewrap">
            <span className="mcp-modal-glyph"><McpIcon size="md" /></span>
            <div>
              <div className="mcp-modal-title">{localize("experts.mcp.title", "MCP Server Management")}</div>
              <div className="mcp-modal-sub">{localize("experts.mcp.subtitle", "Install MCP servers to expand AI tool capabilities")}</div>
            </div>
          </div>
          <div className="mcp-modal-headright">
            {!editing && (
              <button type="button" className="um-btn um-btn--grey" onClick={() => setEditing(true)}>
                <ConfigureIcon size="sm" /><span>{localize("experts.mcp.configure", "Configure MCP")}</span>
              </button>
            )}
            <button type="button" className="mcp-modal-close" onClick={onClose}>
              <XCloseIcon size="md" />
            </button>
          </div>
        </div>

        <div className="mcp-modal-body">
          {editing ? (
            <McpConfigEditor onBack={() => setEditing(false)} onSaved={reload} onToast={onToast} />
          ) : (
            <div className="mcp-panel">
              <div className="mcp-panel-searchrow">
                <div className="um-search um-search--flex">
                  <SearchIcon size="sm" className="um-search-icon" />
                  <input className="um-search-input" value={search} placeholder={localize("experts.mcp.searchPlaceholder", "Search servers...")}
                    onChange={(e) => setSearch(e.target.value)} />
                </div>
                <button type="button" className="um-btn um-btn--grey"
                  onClick={() => {
                    void invoke("open_url", { url: "https://modelcontextprotocol.io/docs" })
                      .catch((error) => onToast?.(localize("experts.mcp.openDocsFailed", "Unable to open MCP docs: {0}", String(error).replace(/^Error:\s*/, ""))));
                  }}>
                  <OpenExternalIcon size="sm" /><span>MCP Hub</span>
                </button>
              </div>

              {loading ? (
                <div className="ec-loading" role="status" aria-busy="true">
                  <Skeleton count={5} height={32} />
                </div>
              ) : servers.length === 0 ? (
                <div className="mcp-empty">
                  <McpIcon size="xl" className="mcp-empty-icon" />
                  <div className="mcp-empty-title">{localize("experts.mcp.emptyTitle", "No MCP Servers")}</div>
                  <div className="mcp-empty-hint">{localize("experts.mcp.emptyHint", "Click Configure to add an MCP server")}</div>
                  <button type="button" className="um-btn um-btn--grey" onClick={() => setEditing(true)}>
                    {localize("common.configure", "Configure")}
                  </button>
                </div>
              ) : filtered.length === 0 ? (
                <div className="mcp-empty">
                  <div className="mcp-empty-hint">{localize("experts.mcp.noMatch", "No servers matching \"{0}\"", search)}</div>
                </div>
              ) : (
                <div className="mcp-list">
                  {filtered.map((s) => (
                    <div key={s.name} className="mcp-item">
                      <div className="mcp-item-main">
                        <span className={`mcp-dot${s.enabled ? " mcp-dot--on" : ""}`} />
                        <div className="mcp-item-info">
                          <div className="mcp-item-name">{s.name}</div>
                          <div className="mcp-item-meta">
                            {s.transport ?? "—"} · {s.enabled ? localize("common.enabled", "Enabled") : localize("common.disabled", "Disabled")}
                            {s.runtimeStatus ? ` · ${s.runtimeStatus === "ready" ? `${localize("experts.mcp.connected", "Connected")}${s.toolCount ? ` (${localize("experts.mcp.toolsCount", "{0} tools", s.toolCount)})` : ""}` : s.runtimeStatus === "failed" ? localize("experts.mcp.connectFailed", "Connection Failed") : s.runtimeStatus === "connecting" ? localize("experts.mcp.connecting", "Connecting") : localize("experts.mcp.disconnected", "Disconnected")}` : ""}
                            {s.disabledReason ? ` · ${s.disabledReason}` : ""}
                          </div>
                          <label className="mcp-email-profile">
                            <span>{localize("experts.mcp.emailProfile", "Email Profile")}</span>
                            <select aria-label={`${s.name} ${localize("experts.mcp.emailProfile", "Email Profile")}`} value={s.emailProfile ?? ""} disabled={updatingProfile === s.name} onChange={(event) => void handleEmailProfile(s, event.target.value)}>
                              {EMAIL_PROFILES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                            </select>
                          </label>
                        </div>
                      </div>
                      <label className="sk-toggle" title={s.enabled ? localize("common.enabled", "Enabled") : localize("common.disabled", "Disabled")}>
                        <input type="checkbox" checked={s.enabled}
                          aria-label={localize("experts.mcp.enableAria", "Enable {0}", s.name)}
                          onChange={() => handleToggle(s, !s.enabled)} />
                        <span className="sk-toggle-track"><span className="sk-toggle-thumb" /></span>
                      </label>
                      <button type="button" className="sk-inst-del" title={localize("common.delete", "Delete")}
                        onClick={() => handleDelete(s)}><DeleteIcon size="sm" /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
