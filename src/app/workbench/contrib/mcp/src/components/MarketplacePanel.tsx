/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { localize } from "@app/nls";
import { Button, Select, Spinner } from "@app/ui-primitives";
import {
  Store,
  RefreshCw,
  PlusCircle,
  Trash2,
  Download,
  Check,
  X,
  Globe,
  Package,
  Puzzle,
  Search as SearchIcon,
  Server,
  Sparkles,
} from "lucide-react";
import {
  marketplaceAction,
  marketplaceList,
} from "@app/ui-contract/pi-client";
import { confirm } from "@app/platform/electron-api";
import {
  findPiPackageCatalogEntry,
  type MarketplacePluginEntry,
  type MarketplaceScanResult,
  type PiPackageCatalogEntry,
} from "@app/shared-types";
import { describeMarketplaceResult } from "../controller/marketplacePriorityToast";
import { buildInstallPreflight, type InstallPreflight } from "../controller/installPreflight";
import { InstallPreflightDialog } from "./InstallPreflightDialog";
import { auditRecord } from "@/lib/audit/auditClient";

interface MarketplacePanelProps {
  sessionId?: string;
  embedded?: boolean;
  showSourceFilter?: boolean;
  showRefreshAction?: boolean;
  showAddSourceAction?: boolean;
  refreshSignal?: number;
  addSourceSignal?: number;
  onToast?: (msg: string) => void;
}

export function MarketplacePanel({
  sessionId: _sessionId,
  embedded = false,
  showSourceFilter = true,
  showRefreshAction = true,
  showAddSourceAction = true,
  refreshSignal = 0,
  addSourceSignal = 0,
  onToast,
}: MarketplacePanelProps) {
  const [sources, setSources] = useState<MarketplaceScanResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedSource, setSelectedSource] = useState("all");
  const [addingSource, setAddingSource] = useState(false);
  const [newSourceUrl, setNewSourceUrl] = useState("");
   
  const [pending, setPending] = useState<
    | {
        kind: "install" | "update";
        source: MarketplaceScanResult;
        plugin: MarketplacePluginEntry;
        plan: InstallPreflight;
      }
    | null
  >(null);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
       
      const resp = await marketplaceList();
      setSources(resp.sources ?? []);
    } catch (e) {
      onToast?.(localize("mcp.marketplace.loadFailed", "Failed to load marketplace: {0}", String(e).replace(/^Error:\s*/, "")));
    } finally {
      setLoading(false);
    }
   }, [onToast]);

  useEffect(() => {
    reload();
  }, [reload]);

  const runInstall = useCallback(
    async (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => {
      const key = `${source.sourceName}/${plugin.name}`;
      setBusy(key);
      try {
        const result = await marketplaceAction(null, {
          type: "install",
          sourceUrlOrPath: source.sourceUrlOrPath,
          pluginRelativePath: plugin.relativePath,
        });
        onToast?.(describeMarketplaceResult(plugin.name, "install", result));
        reload();
      } catch (e) {
        onToast?.(localize("mcp.marketplace.installFailed", "Install failed: {0}", String(e).replace(/^Error:\s*/, "")));
      } finally {
        setBusy(null);
      }
    },
    [onToast, reload],
  );

  const handleUninstall = useCallback(
    async (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => {
      if (!await confirm(localize("mcp.marketplace.confirmUninstall", "Uninstall \"{0}\"?", plugin.name), { tone: "danger" })) return;
      const key = `${source.sourceName}/${plugin.name}`;
      setBusy(key);
      try {
        const result = await marketplaceAction(null, {
          type: "uninstall",
          sourceUrlOrPath: source.sourceUrlOrPath,
          pluginRelativePath: plugin.relativePath,
        });
        onToast?.(describeMarketplaceResult(plugin.name, "uninstall", result));
        reload();
      } catch (e) {
        onToast?.(localize("mcp.marketplace.uninstallFailed", "Uninstall failed: {0}", String(e).replace(/^Error:\s*/, "")));
      } finally {
        setBusy(null);
      }
    },
    [onToast, reload],
  );

  const runUpdate = useCallback(
    async (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => {
      const key = `${source.sourceName}/${plugin.name}`;
      setBusy(key);
      try {
        const result = await marketplaceAction(null, {
          type: "update",
          sourceUrlOrPath: source.sourceUrlOrPath,
          pluginRelativePath: plugin.relativePath,
        });
        onToast?.(describeMarketplaceResult(plugin.name, "update", result));
        reload();
      } catch (e) {
        onToast?.(localize("mcp.marketplace.updateFailed", "Update failed: {0}", String(e).replace(/^Error:\s*/, "")));
      } finally {
        setBusy(null);
      }
    },
    [onToast, reload],
  );

  const requestAction = useCallback(
    (kind: "install" | "update", source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => {
      const plan = buildInstallPreflight(source, plugin);
      try {
        void auditRecord({
          event: "plugin.install.preflight",
          outcome: plan.blockers.length > 0 ? "deny" : "info",
          subject: `${source.sourceName}/${plugin.name}`,
          detail: {
            action: plan.action,
            kind,
            sourceKind: plan.sourceKind,
            risks: plan.risks.map((risk) => risk.id),
            blockers: plan.blockers.map((blocker) => blocker.id),
            takeover: plan.takeover?.capability ?? null,
            requiresConfirmation: plan.requiresConfirmation,
          },
        }).catch(() => undefined);
      } catch {
         
      }
      if (plan.blockers.length > 0) {
        onToast?.(localize("mcp.marketplace.cannotInstall", "Cannot install \"{0}\": {1}", plugin.name, plan.blockers[0]?.detail ?? ""));
        return;
      }
      if (!plan.requiresConfirmation) {
        void (kind === "install" ? runInstall(source, plugin) : runUpdate(source, plugin));
        return;
      }
      setPending({ kind, source, plugin, plan });
    },
    [onToast, runInstall, runUpdate],
  );

  const handleInstall = useCallback(
    (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => requestAction("install", source, plugin),
    [requestAction],
  );

  const handleUpdate = useCallback(
    (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => requestAction("update", source, plugin),
    [requestAction],
  );

  useEffect(() => {
    if (addSourceSignal > 0) setAddingSource(true);
  }, [addSourceSignal]);

  const handleRefreshSource = useCallback(
    async (source?: MarketplaceScanResult) => {
      setBusy(`refresh:${source?.sourceName ?? "all"}`);
      try {
        await marketplaceAction(null, {
          type: "refresh",
          sourceUrlOrPath: source?.sourceUrlOrPath ?? null,
        });
        onToast?.(source ? localize("mcp.marketplace.refreshedOne", "Refreshed \"{0}\"", source.sourceName) : localize("mcp.marketplace.refreshedAll", "Refreshed all sources"));
        reload();
      } catch (e) {
        onToast?.(localize("mcp.marketplace.refreshFailed", "Refresh failed: {0}", String(e).replace(/^Error:\s*/, "")));
      } finally {
        setBusy(null);
      }
    },
    [onToast, reload],
  );

  useEffect(() => {
    if (refreshSignal > 0) void handleRefreshSource();
  }, [refreshSignal, handleRefreshSource]);

  const handleRemoveSource = useCallback(
    async (source: MarketplaceScanResult) => {
      if (!await confirm(localize("mcp.marketplace.confirmRemoveSource", "Remove marketplace source \"{0}\"?", source.sourceName), { tone: "warning", description: localize("mcp.marketplace.confirmRemoveSourceDesc", "Installed plugins will not be deleted.") })) return;
      setBusy(`remove:${source.sourceName}`);
      try {
        await marketplaceAction(null, {
          type: "remove_source",
          sourceUrlOrPath: source.sourceUrlOrPath,
        });
        onToast?.(localize("mcp.marketplace.removedSource", "Removed source \"{0}\"", source.sourceName));
        reload();
      } catch (e) {
        onToast?.(localize("mcp.marketplace.removeFailed", "Remove failed: {0}", String(e).replace(/^Error:\s*/, "")));
      } finally {
        setBusy(null);
      }
    },
    [onToast, reload],
  );

  const handleAddSource = useCallback(async () => {
    const url = newSourceUrl.trim();
    if (!url) return;
    setBusy("add-source");
    try {
      await marketplaceAction(null, { type: "add_source", url });
      onToast?.(localize("mcp.marketplace.addedSource", "Added source {0}", url));
      setNewSourceUrl("");
      setAddingSource(false);
      reload();
    } catch (e) {
      onToast?.(localize("mcp.marketplace.addFailed", "Add failed: {0}", String(e).replace(/^Error:\s*/, "")));
    } finally {
      setBusy(null);
    }
  }, [newSourceUrl, onToast, reload]);

  const allPlugins = useMemo(
    () =>
      sources
        .filter((s) => selectedSource === "all" || s.sourceUrlOrPath === selectedSource)
        .flatMap((s) => s.plugins.map((p) => ({ source: s, plugin: p }))),
    [sources, selectedSource],
  );
  const queryKey = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!queryKey) return allPlugins;
    return allPlugins.filter(
      ({ plugin }) =>
        plugin.name.toLowerCase().includes(queryKey) ||
        (plugin.description ?? "").toLowerCase().includes(queryKey) ||
        (plugin.category ?? "").toLowerCase().includes(queryKey) ||
        (plugin.tags ?? []).some((t) => t.toLowerCase().includes(queryKey)),
    );
  }, [allPlugins, queryKey]);

  const totalPlugins = allPlugins.length;
  const installedCount = useMemo(
    () =>
      allPlugins.reduce(
        (count, { plugin }) =>
          plugin.installStatus === "installed" ? count + 1 : count,
        0,
      ),
    [allPlugins],
  );

  const remoteTotalPackages = useMemo(
    () =>
      sources.reduce((sum, src) => {
        if (src.sourceKindValue !== "remote") return sum;
        const total = src.totalPackages;
        return sum + (typeof total === "number" && total > 0 ? total : 0);
      }, 0),
    [sources],
  );

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 88,
    overscan: 6,
    initialRect: { width: 640, height: 600 },
  });

  useEffect(() => {
    rowVirtualizer.scrollToOffset(0);
  }, [queryKey, selectedSource, rowVirtualizer]);

  return (
    <div className={`marketplace-panel${embedded ? " marketplace-panel--embedded" : ""}`}>
      {!embedded && (
        <div className="marketplace-panel__header">
          <h2 className="marketplace-panel__title">Marketplace</h2>
          <div className="marketplace-panel__actions">
            <button
              className="marketplace-panel__action-btn"
              onClick={() => handleRefreshSource()}
              disabled={loading || busy === "refresh:all"}
              title="Refresh all sources"
            >
              <RefreshCw size={14} /> Refresh All
            </button>
            <button
              className="marketplace-panel__action-btn marketplace-panel__action-btn--primary"
              onClick={() => setAddingSource((v) => !v)}
              title="Add market source"
            >
              <PlusCircle size={14} /> Add Source
            </button>
          </div>
        </div>
      )}

      {addingSource && (
        <div className="marketplace-panel__add-source">
          <input
            type="text"
            className="marketplace-panel__add-input"
            placeholder={localize("mcp.marketplace.addSourcePlaceholder", "https://github.com/owner/repo or local folder")}
            value={newSourceUrl}
            onChange={(e) => setNewSourceUrl(e.target.value)}
            autoFocus
          />
          <button
            className="marketplace-panel__action-btn marketplace-panel__action-btn--primary"
            onClick={handleAddSource}
            disabled={busy === "add-source" || !newSourceUrl.trim()}
          >
            {busy === "add-source" ? "Adding…" : "Add"}
          </button>
          <button
            className="marketplace-panel__action-btn"
            onClick={() => {
              setAddingSource(false);
              setNewSourceUrl("");
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="marketplace-panel__search">
        <div className="marketplace-panel__search-box">
          <SearchIcon size={15} className="marketplace-panel__search-icon" />
          <input
            type="text"
            className="marketplace-panel__search-input"
            placeholder="Search official plugins, MCP servers, or skills..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {sources.length > 0 && showSourceFilter && (
          <Select
            aria-label="Filter by marketplace source"
            className="settings-select"
            value={selectedSource}
            onValueChange={setSelectedSource}
          >
            <option value="all">All Sources ({sources.length})</option>
            {sources.map((src) => (
              <option key={src.sourceUrlOrPath || src.sourceName} value={src.sourceUrlOrPath}>
                {src.sourceName} ({src.plugins.length})
              </option>
            ))}
          </Select>
        )}
        {embedded && (showRefreshAction || showAddSourceAction) && (
          <div className="marketplace-panel__actions">
            {showRefreshAction && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                leadingIcon={<RefreshCw size={14} />}
                onClick={() => handleRefreshSource()}
                disabled={loading || busy === "refresh:all"}
                title="Refresh all sources"
              >
                Refresh
              </Button>
            )}
            {showAddSourceAction && (
              <Button
                type="button"
                variant="primary"
                size="md"
                leadingIcon={<PlusCircle size={14} />}
                onClick={() => setAddingSource((v) => !v)}
                title="Add market source"
              >
                Add Source
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="marketplace-panel__stats">
        {sources.length} sources · {totalPlugins} plugins · {installedCount} installed
        {remoteTotalPackages > 0
          ? ` · ${localize("mcp.marketplace.remoteTotal", "{0} remote packages", remoteTotalPackages.toLocaleString("en-US"))}`
          : ""}
        {loading && (
          <span className="marketplace-panel__loading-inline" role="status" aria-label="Loading marketplace sources">
            <Spinner size={13} className="marketplace-panel__spinner" label="Loading marketplace sources" />
            <span>Loading...</span>
          </span>
        )}
      </div>

      {null}

      {sources.length === 0 && !loading && (
        <div className="marketplace-panel__empty">
          <Store size={48} color="var(--wb-text-tertiary)" />
          <p>No marketplace sources configured.</p>
          <p className="marketplace-panel__hint">
            {localize("mcp.marketplace.addSourceHint", "Click \"Add Source\" to register a local marketplace directory. Sources are saved in your App data directory.")}
          </p>
        </div>
      )}

      {filtered.length > 0 && (
        <div
          ref={scrollContainerRef}
          className="marketplace-panel__virtual-scroll"
          style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 4 }}
        >
          <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative", width: "100%" }}>
            {rowVirtualizer.getVirtualItems().map((vRow) => {
              const entry = filtered[vRow.index];
              if (!entry) return null;
              const { source, plugin } = entry;
              return (
                <div
                  key={`${source.sourceUrlOrPath}/${plugin.relativePath}`}
                  ref={rowVirtualizer.measureElement}
                  data-index={vRow.index}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vRow.start}px)`,
                    paddingBottom: 8,
                  }}
                >
                  <MarketplacePluginCard
                    plugin={plugin}
                    sourceName={source.sourceName}
                    busy={busy === `${source.sourceName}/${plugin.name}`}
                    onInstall={handleInstall}
                    onUninstall={handleUninstall}
                    onUpdate={handleUpdate}
                    sourceRef={source}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
      {filtered.length === 0 && !loading && sources.length > 0 && (
        <div className="marketplace-panel__empty">No matching plugins found</div>
      )}
      {loading && filtered.length === 0 && (
        <div className="marketplace-panel__loading" role="status" aria-busy="true" data-testid="marketplace-loading-spinner">
          <Spinner size={24} className="marketplace-panel__spinner" label="Loading official marketplace" />
          <span>Loading official marketplace...</span>
        </div>
      )}

      <InstallPreflightDialog
        open={pending !== null}
        plan={pending?.plan ?? null}
        onCancel={() => setPending(null)}
        onConfirm={() => {
          const action = pending;
          setPending(null);
          if (!action) return;
          void (action.kind === "install" ? runInstall(action.source, action.plugin) : runUpdate(action.source, action.plugin));
        }}
      />
    </div>
  );
}

function buildPluginIconCandidates(iconUrl?: string, homepage?: string): string[] {
  const candidates: string[] = [];
  const pushUnique = (url?: string) => {
    if (url && /^https:\/\//i.test(url) && !candidates.includes(url)) {
      candidates.push(url);
    }
  };
  pushUnique(iconUrl);

  const extractDomain = (raw?: string): string | undefined => {
    if (!raw) return undefined;
    try {
      const u = new URL(raw);
      if (u.hostname === "www.google.com" && u.pathname.startsWith("/s2/favicons")) {
        return u.searchParams.get("domain") || undefined;
      }
      if (u.hostname === "icons.duckduckgo.com" && u.pathname.startsWith("/ip3/")) {
        return u.pathname.slice(5).replace(/\.ico$/i, "") || undefined;
      }
      if (u.protocol === "https:" && u.hostname && u.hostname !== "github.com") {
        return u.hostname;
      }
    } catch {
      // ignore invalid URLs
    }
    return undefined;
  };

  const domain = extractDomain(iconUrl) ?? extractDomain(homepage);
  if (domain) {
    const labels = domain.split(".").filter(Boolean);
    const apex = labels.length > 2 ? labels.slice(-2).join(".") : domain;
    pushUnique(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`);
    pushUnique(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(apex)}&sz=64`);
    pushUnique(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(apex)}.ico`);
  }
  return candidates;
}

function PluginAvatar({
  iconUrl,
  homepage,
  name,
  hasMcp,
  skillCount,
}: {
  iconUrl?: string;
  homepage?: string;
  name: string;
  hasMcp: boolean;
  skillCount: number;
}) {
  const candidates = useMemo(() => buildPluginIconCandidates(iconUrl, homepage), [iconUrl, homepage]);
  const [attemptIndex, setAttemptIndex] = useState(0);
  useEffect(() => {
    setAttemptIndex(0);
  }, [iconUrl, homepage]);
  const activeSrc = candidates[attemptIndex];
  if (activeSrc) {
    return (
      <div className="mp-plugin__icon">
        <img
          src={activeSrc}
          alt=""
          className="mp-plugin__icon-img"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setAttemptIndex((prev) => prev + 1)}
        />
      </div>
    );
  }
  const FallbackIcon = hasMcp ? Server : skillCount > 0 ? Sparkles : name.includes("/") ? Package : Puzzle;
  return (
    <div className="mp-plugin__icon" aria-hidden="true">
      <FallbackIcon size={17} strokeWidth={1.75} />
    </div>
  );
}

const MarketplacePluginCard = memo(function MarketplacePluginCard({
  plugin,
  sourceName,
  busy,
  onInstall,
  onUninstall,
  onUpdate,
  sourceRef,
}: {
  plugin: MarketplacePluginEntry;
  sourceName?: string;
  busy: boolean;
  onInstall: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
  onUninstall: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
  onUpdate: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
  sourceRef: MarketplaceScanResult;
}) {
  const installed = plugin.installStatus === "installed";

  const piPriorityEntry: PiPackageCatalogEntry | undefined = useMemo(
    () => (installed ? findPiPackageCatalogEntry(plugin.name) : undefined),
    [installed, plugin.name],
  );
  const showPiPriorityChip = !!piPriorityEntry?.passthrough;
  return (
    <div className={`mp-plugin ${installed ? "mp-plugin--installed" : ""}`}>
      <PluginAvatar
        iconUrl={plugin.iconUrl}
        homepage={plugin.homepage}
        name={plugin.name}
        hasMcp={plugin.hasMcp}
        skillCount={plugin.skillCount}
      />
      <div className="mp-plugin__body">
        <div className="mp-plugin__name">
          {plugin.name}
          {plugin.version && (
            <span className="mp-plugin__version">v{plugin.version}</span>
          )}
          {installed && (
            <span className="mp-plugin__badge mp-plugin__badge--installed">
              <Check size={10} /> Installed
              {plugin.installedVersion && plugin.installedVersion !== plugin.version
                ? ` (v${plugin.installedVersion})`
                : ""}
            </span>
          )}
          {showPiPriorityChip && piPriorityEntry && (
            <span
              className="mp-plugin__badge mp-plugin__badge--pi-priority"
              title={localize("mcp.marketplace.nativePriorityTooltip", "App will prioritize the native implementation (capability: {0})", piPriorityEntry.capability)}
              data-capability={piPriorityEntry.capability}
            >
              <span className="mp-plugin__pi-glyph" aria-hidden="true">π</span>
              Native · {piPriorityEntry.capabilityLabel}
            </span>
          )}
          {plugin.category && (
            <span className="mp-plugin__badge">{plugin.category}</span>
          )}
        </div>
        {plugin.description && (
          <div className="mp-plugin__desc">{plugin.description}</div>
        )}
        <div className="mp-plugin__meta">
          {sourceName && <span>Source: {sourceName}</span>}
          {plugin.author && <span>Author: {plugin.author}</span>}
          {plugin.skillCount > 0 && <span>{plugin.skillCount} Skills</span>}
          {plugin.hasAgents && <span>Agents</span>}
          {plugin.hasHooks && <span>Hooks</span>}
          {plugin.hasMcp && <span>MCP</span>}
          {plugin.homepage && (
            <a
              href={plugin.homepage}
              target="_blank"
              rel="noreferrer"
              className="mp-plugin__link"
            >
              {localize("mcp.marketplace.homepage", "Homepage")}
            </a>
          )}
        </div>
      </div>
      <div className="mp-plugin__actions">
        {busy ? (
          <span className="mp-plugin__busy">Processing…</span>
        ) : installed ? (
          <>
            {plugin.installedVersion &&
              plugin.installedVersion !== plugin.version && (
                <button
                  className="mp-plugin__btn mp-plugin__btn--update"
                  onClick={() => onUpdate(sourceRef, plugin)}
                  title={localize("mcp.marketplace.updateToVersion", "Update to v{0}", plugin.version ?? "")}
                >
                  {localize("mcp.marketplace.update", "Update")}
                </button>
              )}
            <button
              className="mp-plugin__btn mp-plugin__btn--danger"
              onClick={() => onUninstall(sourceRef, plugin)}
            >
              {localize("mcp.marketplace.uninstall", "Uninstall")}
            </button>
          </>
        ) : (
          <button
            className="mp-plugin__btn mp-plugin__btn--install"
            onClick={() => onInstall(sourceRef, plugin)}
          >
            <Download size={12} /> Install
          </button>
        )}
      </div>
    </div>
  );
  },
);
