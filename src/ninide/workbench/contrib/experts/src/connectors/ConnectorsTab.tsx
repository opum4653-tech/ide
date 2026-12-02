/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openOne } from "@ninide/platform/electron-api";
import {
  SearchIcon, AddCircleIcon, FolderOpenIcon, RefreshCwIcon, McpIcon,
} from "@ninide/ui-primitives/icons";
import { Skeleton } from "@ninide/ui-primitives";
import {
  connectorsDefaultRoot, connectorsLoad, connectorsReadMcpConfig,
  connectorsCliAuth, connectorsCliAuthCancel, connectorsCliSkillsDir,
  connectorsCliStatus, connectorsCliUnauth,
  mcpAuthCancel, mcpAuthStatus, mcpAuthTrigger, mcpConfigRead, mcpConfigSave,
  onConnectorCliAuthUrl, onConnectorCliAuthLog, openUrl, skillsAdd,
} from "@ninide/ui-contract/pi-client";
import { ensureSession } from "@/lib/agent/ensureSession";
import { useSessionStore } from "@ninide/ui-state/session-store";
import type { ConnectorCatalog, ConnectorCliStatus, ConnectorItem } from "@ninide/shared-types";
import { Chip } from "../shared/components/ui";
import { ConnectorCard } from "./ConnectorCard";
import { ConnectorDetailModal } from "./ConnectorDetailModal";
import { ConnectorTokenForm } from "./ConnectorTokenForm";
import { ConnectorAuthModal } from "./ConnectorAuthModal";
import { ConnectorQrModal } from "./ConnectorQrModal";
import { McpModal } from "./McpModal";
import { englishIdentifier, englishText } from "../shared/controller/englishText";

const LS_ROOT = "connectorsRoot";
const DEFAULT_PICK = "C:/Users/chenr/.workbuddy/connectors-marketplace";

interface Props {
  pills: React.ReactNode;
  onToast?: (m: string) => void;
}

export type ConnectorAuthState = "none" | "installed" | "needs-auth" | "authed";

type AuthPhase =
  | { kind: "oauth"; connector: ConnectorItem; serverNames: string[]; error?: string }
  | { kind: "cli"; connector: ConnectorItem; url?: string; qrModal: boolean; logs: string[] };

const OAUTH_MODES = new Set(["server-side", "oneid-token", "gateway", "mcp"]);

function substitutePlaceholders(v: unknown, env: Record<string, string>): unknown {
  if (typeof v === "string") {
    return v.replace(/\$\{([A-Za-z0-9_]+)\}/g, (m, k) => env[k] ?? m);
  }
  if (Array.isArray(v)) return v.map((x) => substitutePlaceholders(x, env));
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, substitutePlaceholders(x, env)]),
    );
  }
  return v;
}

function nameMatches(name: string, c: ConnectorItem): boolean {
  return name === c.id || name === c.source;
}

export function ConnectorsTab({ pills, onToast }: Props) {
  const [root, setRoot] = useState<string>(() => {
    try { return localStorage.getItem(LS_ROOT) || ""; } catch { return ""; }
  });
  const [catalog, setCatalog] = useState<ConnectorCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [needPick, setNeedPick] = useState(false);

  const [search, setSearch] = useState("");
  const [cat, setCat] = useState<string | null>(null);
   
  const [modalConnector, setModalConnector] = useState<ConnectorItem | null>(null);
   
  const [mcpOpen, setMcpOpen] = useState(false);
  const [mcpEditing, setMcpEditing] = useState(false);

  const [installedServers, setInstalledServers] = useState<Set<string>>(new Set());
   
  const [needsAuth, setNeedsAuth] = useState<Set<string>>(new Set());
   
  const [cliStatus, setCliStatus] = useState<Record<string, ConnectorCliStatus>>({});
   
  const [authPhase, setAuthPhase] = useState<AuthPhase | null>(null);
   
  const [tokenPrefill, setTokenPrefill] = useState<Record<string, string>>({});
   
  const connectingRef = useRef(false);

  const oauthDismissedRef = useRef(false);

  const persist = (r: string) => { try { localStorage.setItem(LS_ROOT, r); } catch {   } };

  const loadCatalog = useCallback(async (r: string) => {
    setLoading(true); setError(""); setNeedPick(false);
    try {
      const c = await connectorsLoad(r);
      setCatalog(c);
      setRoot(c.root || r);
      persist(c.root || r);
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ""));
      setCatalog(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    (async () => {
      if (root) { loadCatalog(root); return; }
      try {
        const d = await connectorsDefaultRoot();
        if (disposed) return;
        if (d) loadCatalog(d);
        else setNeedPick(true);
      } catch {
        if (!disposed) setNeedPick(true);
      }
    })();
    return () => { disposed = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const file = await mcpConfigRead();
      const parsed = JSON.parse(file.content);
      const servers = (parsed?.mcpServers && typeof parsed.mcpServers === "object")
        ? Object.keys(parsed.mcpServers as Record<string, unknown>)
        : [];
      setInstalledServers(new Set(servers));
    } catch {   }
    const sid = useSessionStore.getState().sessionId;
    if (sid) {
      try {
        const entries = await mcpAuthStatus(sid);
        setNeedsAuth(new Set(entries.map((e) => e.serverName)));
      } catch {   }
    }
  }, []);

  useEffect(() => { refreshState(); }, [refreshState]);

  useEffect(() => {
    if (!catalog) return;
    const cliConnectors = catalog.connectors.filter((c) => c.kind === "cli");
    if (cliConnectors.length === 0) return;
    let disposed = false;
    (async () => {
      for (const c of cliConnectors) {
        if (disposed) return;
        try {
          const st = await connectorsCliStatus(catalog.root, c.source);
          if (disposed) return;
          setCliStatus((m) => (m[c.source] ? m : { ...m, [c.source]: st }));
        } catch {   }
      }
    })();
    return () => { disposed = true; };
  }, [catalog]);

  const authPhaseRef = useRef<AuthPhase | null>(null);
  useEffect(() => { authPhaseRef.current = authPhase; }, [authPhase]);
  useEffect(() => {
    let unUrl: (() => void) | undefined;
    let unLog: (() => void) | undefined;
    onConnectorCliAuthUrl((e) => {
      const cur = authPhaseRef.current;
      if (cur?.kind === "cli" && cur.connector.source === e.source) {

        if (!e.qrModal && !e.suppressBrowser && cur.url !== e.url) {
          openUrl(e.url).catch(() => {});
        }
      }
      setAuthPhase((p) => (
        p?.kind === "cli" && p.connector.source === e.source
          ? { ...p, url: e.url, qrModal: e.qrModal }
          : p
      ));
    }).then((u) => { unUrl = u; });
    onConnectorCliAuthLog((e) => {
      setAuthPhase((p) => {
        if (p?.kind !== "cli" || p.connector.source !== e.source) return p;
        const logs = [...p.logs, e.line].slice(-50);
        return { ...p, logs };
      });
    }).then((u) => { unLog = u; });
    return () => { unUrl?.(); unLog?.(); };
  }, []);

  const chooseDir = useCallback(async () => {
    try {
      const pick = await openOne({
        directory: true, multiple: false, title: "Choose connectors directory",
        defaultPath: root || DEFAULT_PICK,
      });
      if (!pick) return;
      await loadCatalog(pick);
      if (!error) onToast?.(`Connectors directory changed to ${pick}`);
    } catch {   }
  }, [root, loadCatalog, onToast, error]);

  const openEditor = () => { setMcpEditing(true); setMcpOpen(true); };
  const openMcpList = () => { setMcpEditing(false); setMcpOpen(true); };

  const [tokenFormConnector, setTokenFormConnector] = useState<ConnectorItem | null>(null);

  const installConnector = useCallback(async (
    c: ConnectorItem,
    sessionId: string,
    tokenEnv?: Record<string, string>,
  ): Promise<string[]> => {
    if (!root || !c.source) return [];
    const raw = await connectorsReadMcpConfig(root, c.source);
    const incoming = raw.trim() ? JSON.parse(raw) : null;
    let incomingServers = (incoming?.mcpServers ?? {}) as Record<string, Record<string, unknown>>;

    if (tokenEnv && Object.keys(tokenEnv).length > 0) {
      incomingServers = Object.fromEntries(
        Object.entries(incomingServers).map(([name, cfg]) => {

          const next = substitutePlaceholders(cfg, tokenEnv) as Record<string, unknown>;
          next.env = { ...(next.env as Record<string, string> ?? {}), ...tokenEnv };
          return [name, next];
        }),
      );
    }

    const existing = await mcpConfigRead();
    let merged: Record<string, unknown>;
    try {
      const parsed = JSON.parse(existing.content);
      merged = (parsed.mcpServers && typeof parsed.mcpServers === "object")
        ? parsed.mcpServers as Record<string, unknown>
        : {};
    } catch {
      merged = {};
    }
    for (const [name, cfg] of Object.entries(incomingServers)) {
      merged[name] = cfg;
    }
    await mcpConfigSave(JSON.stringify({ mcpServers: merged }, null, 2), sessionId);
    return Object.keys(incomingServers);
  }, [root]);

  const startOauthFlow = useCallback(async (
    c: ConnectorItem,
    sessionId: string,
    serverNames: string[],
  ) => {
    oauthDismissedRef.current = false;
    setAuthPhase({ kind: "oauth", connector: c, serverNames });
    try {
      for (const name of serverNames) {
        const res = await mcpAuthTrigger(sessionId, name);
        if (res.status === "authenticated") continue;
        const detail = res.error
          || (res.status === "setup_required" ? "This service needs additional configuration." : "Authorization failed.");
        setAuthPhase((p) => (p?.kind === "oauth" ? { ...p, error: detail } : p));
        return;
      }
      if (!oauthDismissedRef.current) {
        setAuthPhase(null);
        onToast?.(`${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} authorized`);
      }
    } catch (e) {
      const msg = String(e).replace(/^Error:\s*/, "");
      setAuthPhase((p) => (p?.kind === "oauth" ? { ...p, error: msg } : p));
    } finally {
      refreshState();
    }
  }, [onToast, refreshState]);

  const startCliAuth = useCallback(async (c: ConnectorItem) => {
    setAuthPhase({ kind: "cli", connector: c, qrModal: false, logs: [] });
    try {
      const res = await connectorsCliAuth(root, c.source);
      setAuthPhase(null);
      if (res.ok && res.authed) {
         
        try {
          const dir = await connectorsCliSkillsDir(root, c.source);
          if (dir) await skillsAdd(dir);
        } catch {   }
        onToast?.(`${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} authorized`);
      } else {
        onToast?.(`${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} authorization incomplete${res.error ? `: ${res.error}` : ""}`);
      }
    } catch (e) {
      setAuthPhase(null);
      onToast?.(`${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} authorization failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      try {
        const st = await connectorsCliStatus(root, c.source);
        setCliStatus((m) => ({ ...m, [c.source]: st }));
      } catch {   }
    }
  }, [root, onToast]);

  const handleConnect = useCallback(async (c: ConnectorItem) => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setModalConnector(null);
    try {
       
      if (c.kind === "cli") {
        await startCliAuth(c);
        return;
      }

      const mode = (c.authMode ?? "").toLowerCase();

      if (mode === "token" && c.tokenSchema && c.tokenSchema.fields.length > 0) {

        let prefill: Record<string, string> = {};
        try {
          const raw = await connectorsReadMcpConfig(root, c.source);
          const names = Object.keys((JSON.parse(raw)?.mcpServers ?? {}) as Record<string, unknown>);
          const existing = JSON.parse((await mcpConfigRead()).content);
          for (const n of names) {
            const env = (existing?.mcpServers?.[n]?.env ?? {}) as Record<string, string>;
            for (const f of c.tokenSchema.fields) {
              if (env[f.key]) prefill[f.key] = env[f.key];
            }
          }
        } catch {   }
        setTokenPrefill(prefill);
        setTokenFormConnector(c);
        return;
      }

      const sessionId = await ensureSession();
      const names = await installConnector(c, sessionId);
      await refreshState();
      if (names.length === 0) {
        onToast?.(`${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} has no MCP configuration. MCP settings opened.`);
        openMcpList();
        return;
      }
      if (mode === "token") {
        onToast?.(`Connected ${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} (${names.length} services)`);
        return;
      }

      if (OAUTH_MODES.has(mode)) {
        await startOauthFlow(c, sessionId, names);
        return;
      }
      let flagged: string[] = [];
      try {
        const entries = await mcpAuthStatus(sessionId);
        flagged = entries.map((e) => e.serverName).filter((n) => names.includes(n));
      } catch {   }
      if (flagged.length > 0) {
        await startOauthFlow(c, sessionId, flagged);
      } else {
        onToast?.(`Connected ${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} (${names.length} services)`);
      }
    } catch (e) {
      onToast?.(`Connection failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      connectingRef.current = false;
    }
  }, [root, installConnector, refreshState, startCliAuth, startOauthFlow, onToast]);

  const commitTokenConnect = useCallback(async (c: ConnectorItem, values: Record<string, string>) => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setTokenFormConnector(null);
    try {
      const sessionId = await ensureSession();
      const names = await installConnector(c, sessionId, values);
      await refreshState();
      onToast?.(names.length > 0
        ? `Connected ${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} (${names.length} services)`
        : `${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} has no MCP configuration`);
    } catch (e) {
      onToast?.(`Connection failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      connectingRef.current = false;
    }
  }, [installConnector, refreshState, onToast]);

  const handleUnauth = useCallback(async (c: ConnectorItem) => {
    if (c.kind !== "cli") return;
    try {
      await connectorsCliUnauth(root, c.source);
      onToast?.(`${englishText(c.nameEn || c.name, englishIdentifier(c.id, "Connector"))} authorization revoked`);
      const st = await connectorsCliStatus(root, c.source);
      setCliStatus((m) => ({ ...m, [c.source]: st }));
    } catch (e) {
      onToast?.(`Could not revoke authorization: ${String(e).replace(/^Error:\s*/, "")}`);
    }
  }, [root, onToast]);

  const stateOf = useCallback((c: ConnectorItem): ConnectorAuthState => {
    if (c.kind === "cli") {
      return cliStatus[c.source]?.authed ? "authed" : "none";
    }
    const installed = [...installedServers].some((n) => nameMatches(n, c));
    if (!installed) return "none";
    const na = [...needsAuth].some((n) => nameMatches(n, c));
    return na ? "needs-auth" : "installed";
  }, [cliStatus, installedServers, needsAuth]);

  const chips = useMemo(() => {
    const present = new Set((catalog?.connectors ?? []).map((c) => c.cat));
    const out: { id: string | null; label: string }[] = [{ id: null, label: "All" }];
    for (const c of catalog?.categories ?? []) {
      if (present.has(c.id)) out.push({ id: c.id, label: englishText(c.zh, englishIdentifier(c.id, "Other")) });
    }
    return out;
  }, [catalog]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog?.connectors ?? []).filter((c) => {
      if (cat && c.cat !== cat) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.desc.toLowerCase().includes(q) ||
        (c.nameEn ?? "").toLowerCase().includes(q)
      );
    });
  }, [catalog, cat, search]);

  if (needPick && !catalog) {
    return (
      <div className="um-page">
        <header className="um-topbar"><div className="um-topbar-left">{pills}</div></header>
        <div className="um-scroll">
          <div className="ec-empty">
            <FolderOpenIcon size="xl" className="ec-empty-icon" />
            <p>No connectors directory was found</p>
            <p className="ec-empty-hint">Choose a marketplace directory containing <code>.codebuddy-connector/connectors.json</code>.</p>
            <button type="button" className="um-btn um-btn--primary" onClick={chooseDir}>
              <FolderOpenIcon size="sm" /><span>Choose directory</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="um-page">
      <header className="um-topbar">
        <div className="um-topbar-left">{pills}</div>
        <div className="um-topbar-right">
          <div className="um-search">
            <SearchIcon size="sm" className="um-search-icon" />
            <input className="um-search-input" value={search} placeholder="Search connectors"
              onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button type="button" className="um-btn um-btn--grey" onClick={openEditor}>
            <AddCircleIcon size="sm" /><span>Custom connector</span>
          </button>
        </div>
      </header>

      <div className="um-scroll">
        <div className="ec-source-bar">
          <button type="button" className="ec-source-btn" onClick={chooseDir} title="Change source directory">
            <FolderOpenIcon size="sm" /><span>Choose directory</span>
          </button>
          <button type="button" className="ec-source-btn" onClick={() => root && loadCatalog(root)}
            disabled={loading} title="Refresh">
            <RefreshCwIcon size="sm" />
          </button>
        </div>

        {loading && !catalog && (
          <div className="ec-grid" aria-busy="true">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} height={160} borderRadius={14} />
            ))}
          </div>
        )}
        {error && (
          <div className="ec-error">
            Could not load connectors: {error}
            <button type="button" className="ec-source-btn" onClick={chooseDir}>Choose directory</button>
          </div>
        )}

        {catalog && (
          <>
            <div className="ec-chips">
              {chips.map((c) => (
                <Chip key={c.id ?? "all"} label={c.label}
                  active={cat === c.id} onClick={() => setCat(c.id)} />
              ))}
            </div>

            {visible.length === 0 ? (
              <div className="ec-empty">
                <McpIcon size="xl" className="ec-empty-icon" />
                <p>{search ? `No connectors match "${search}"` : "No connectors in this category"}</p>
              </div>
            ) : (
              <div className="cn-grid">
                {visible.map((c) => (
                  <ConnectorCard key={c.id} connector={c} authState={stateOf(c)}
                    root={root}
                    onOpen={setModalConnector} onConfigure={handleConnect} />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {modalConnector && (
        <ConnectorDetailModal
          connector={modalConnector}
          root={root}
          authState={stateOf(modalConnector)}
          onClose={() => setModalConnector(null)}
          onConfigure={() => handleConnect(modalConnector)}
          onUnauth={() => handleUnauth(modalConnector)}
          onToast={onToast}
        />
      )}

      {tokenFormConnector && tokenFormConnector.tokenSchema && (
        <ConnectorTokenForm
          connector={tokenFormConnector}
          root={root}
          initialValues={tokenPrefill}
          onClose={() => setTokenFormConnector(null)}
          onSubmit={(values) => commitTokenConnect(tokenFormConnector, values)}
        />
      )}

      {authPhase?.kind === "oauth" && (
        <ConnectorAuthModal
          connector={authPhase.connector}
          root={root}
          error={authPhase.error}
          onClose={() => {
            oauthDismissedRef.current = true;
            for (const serverName of authPhase.serverNames) mcpAuthCancel(serverName).catch(() => {});
            setAuthPhase(null);
          }}
        />
      )}

      {authPhase?.kind === "cli" && (
        <ConnectorQrModal
          connector={authPhase.connector}
          root={root}
          url={authPhase.url}
          showQr={authPhase.qrModal}
          logs={authPhase.logs}
          onCancel={() => {
            connectorsCliAuthCancel(authPhase.connector.source).catch(() => {});
            setAuthPhase(null);
          }}
          onToast={onToast}
        />
      )}

      {mcpOpen && (
        <McpModal onClose={() => setMcpOpen(false)} onToast={onToast} initialEditing={mcpEditing} />
      )}
    </div>
  );
}
