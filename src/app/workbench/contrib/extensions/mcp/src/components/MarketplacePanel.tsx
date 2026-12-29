/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { localize } from "@app/nls";
import { Button, RefreshButton, Select, Skeleton, SkeletonCardGrid, Spinner, WorkbenchWatermark } from "@app/primitives";
import {
  Store,
  PlusCircle,
  X,
  Search as SearchIcon,
  ChevronRight,
  ChevronLeft,
} from "lucide-react";
import {
  marketplaceAction,
  marketplaceList,
} from "@app/contract/ninsorAgentClient";
import { confirm } from "@app/platform/electronApi";
import type { MarketplacePluginEntry, MarketplaceScanResult } from "@app/sharedTypes";
import { describeMarketplaceResult } from "../controller/marketplacePriorityToast";
import { buildInstallPreflight, type InstallPreflight } from "../controller/installPreflight";
import { buildMarketplaceSections } from "../controller/marketplaceSections";
import { InstallPreflightDialog } from "./InstallPreflightDialog";
import { MarketplacePluginCard } from "./MarketplacePluginCard";
import { MarketplaceDetail } from "./MarketplaceDetail";
import { auditRecord } from "@/lib/audit/auditClient";
import styles from "./CustomizePage.module.css";

interface MarketplacePanelProps {
  sessionId?: string;
  embedded?: boolean;
  showSourceFilter?: boolean;
  showRefreshAction?: boolean;
  showAddSourceAction?: boolean;
  refreshSignal?: number;
  addSourceSignal?: number;
  hideSearch?: boolean;
  hideStats?: boolean;
  categorized?: boolean;
  selectedSource?: string;
  onSourcesLoaded?: (sources: ReadonlyArray<{ sourceUrlOrPath: string; sourceName: string; count: number }>) => void;
  searchQuery?: string;
  onSearchQueryChange?: (value: string) => void;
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
  hideSearch = false,
  hideStats = false,
  categorized = false,
  selectedSource: controlledSource,
  onSourcesLoaded,
  searchQuery,
  onSearchQueryChange,
  onToast,
}: MarketplacePanelProps) {
  const [sources, setSources] = useState<MarketplaceScanResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [internalQuery, setInternalQuery] = useState("");
  const query = searchQuery ?? internalQuery;
  const setQuery = onSearchQueryChange ?? setInternalQuery;
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [internalSource, setInternalSource] = useState("all");
  const selectedSource = controlledSource ?? internalSource;
  const setSelectedSource = setInternalSource;
  const [expandedSectionId, setExpandedSectionId] = useState<string | null>(null);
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
      const loaded = resp.sources ?? [];
      setSources(loaded);
      onSourcesLoaded?.(
        loaded.map((src) => ({
          sourceUrlOrPath: src.sourceUrlOrPath,
          sourceName: src.sourceName,
          count: src.plugins.length,
        })),
      );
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
  const detailEntry = useMemo(() => {
    if (!detailKey) return null;
    for (const source of sources) {
      for (const plugin of source.plugins) {
        if (`${source.sourceUrlOrPath}/${plugin.relativePath}` === detailKey) return { source, plugin };
      }
    }
    return null;
  }, [detailKey, sources]);
  const handleOpenDetail = useCallback((source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => {
    setDetailKey(`${source.sourceUrlOrPath}/${plugin.relativePath}`);
  }, []);

  const activeSources = useMemo(
    () => sources.filter((s) => selectedSource === "all" || s.sourceUrlOrPath === selectedSource),
    [sources, selectedSource],
  );
  const sections = useMemo(
    () => (categorized ? buildMarketplaceSections(activeSources, allPlugins) : []),
    [categorized, activeSources, allPlugins],
  );
  const expandedSection = useMemo(
    () => (expandedSectionId ? sections.find((sec) => sec.id === expandedSectionId) ?? null : null),
    [expandedSectionId, sections],
  );
  const listEntries = expandedSection ? expandedSection.items : filtered;
  const showCategorizedOverview =
    categorized && !queryKey && !expandedSection && selectedSource === "all" && sections.length > 0;

  const COLUMN_COUNT = 2;
  const rowCount = Math.ceil(listEntries.length / COLUMN_COUNT);
  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 64,
    overscan: 6,
    initialRect: { width: 720, height: 600 },
  });

  useEffect(() => {
    setExpandedSectionId(null);
  }, [selectedSource]);

  useEffect(() => {
    rowVirtualizer.scrollToOffset(0);
  }, [queryKey, selectedSource, expandedSectionId, rowVirtualizer]);

  if (detailEntry) {
    const { source, plugin } = detailEntry;
    return (
      <div className={`marketplace-panel${embedded ? " marketplace-panel--embedded" : ""}`}>
        <MarketplaceDetail
          source={source}
          plugin={plugin}
          busy={busy === `${source.sourceName}/${plugin.name}`}
          onBack={() => setDetailKey(null)}
          onInstall={handleInstall}
          onUninstall={handleUninstall}
          onUpdate={handleUpdate}
        />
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

  return (
    <div className={`marketplace-panel${embedded ? " marketplace-panel--embedded" : ""}`}>
      {!embedded && (
        <div className="marketplace-panel__header">
          <h2 className="marketplace-panel__title">Marketplace</h2>
          <div className="marketplace-panel__actions">
            <RefreshButton
              variant="unstyled"
              className="marketplace-panel__action-btn"
              iconSize={14}
              onRefresh={() => handleRefreshSource()}
              loading={loading || busy === "refresh:all"}
              disabled={loading || busy === "refresh:all"}
              title="Refresh all sources"
            >
              {" "}Refresh All
            </RefreshButton>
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

      {(!hideSearch || (showSourceFilter && sources.length > 0) || (embedded && (showRefreshAction || showAddSourceAction))) && (
      <div className="marketplace-panel__search">
        {!hideSearch && (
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
        )}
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
              <RefreshButton
                variant="secondary"
                size="md"
                iconSize={14}
                onRefresh={() => handleRefreshSource()}
                loading={loading || busy === "refresh:all"}
                disabled={loading || busy === "refresh:all"}
                title="Refresh all sources"
              >
                Refresh
              </RefreshButton>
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
      )}

      {!hideStats && (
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
      )}

      {null}

      {sources.length === 0 && !loading && (
        <div className="marketplace-panel__empty">
          <WorkbenchWatermark
            surface="panel"
            compact
            title="No marketplace sources configured."
            subtitle={localize("mcp.marketplace.addSourceHint", "Click \"Add Source\" to register a local marketplace directory. Sources are saved in your App data directory.")}
          />
        </div>
      )}

      {showCategorizedOverview ? (
        <div className={styles.catalogSections} data-testid="discover-sections">
          {sections.map((section) => (
            <section key={section.id} className={styles.catalogSection}>
              <button
                type="button"
                className={styles.catalogSectionHeading}
                onClick={() => setExpandedSectionId(section.id)}
                data-testid={`discover-section-${section.id}`}
              >
                <span>{section.title}</span>
                <ChevronRight size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <div className={styles.catalogGrid}>
                {section.preview.map(({ source, plugin }) => (
                  <MarketplacePluginCard
                    key={`${section.id}:${source.sourceUrlOrPath}/${plugin.relativePath}`}
                    plugin={plugin}
                    busy={busy === `${source.sourceName}/${plugin.name}`}
                    onOpen={handleOpenDetail}
                    onInstall={handleInstall}
                    onUninstall={handleUninstall}
                    onUpdate={handleUpdate}
                    sourceRef={source}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : listEntries.length > 0 ? (
        <>
          {expandedSection && (
            <div className={styles.catalogBackRow}>
              <button
                type="button"
                className={styles.catalogSectionHeading}
                onClick={() => setExpandedSectionId(null)}
                data-testid="discover-section-back"
              >
                <ChevronLeft size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>{expandedSection.title}</span>
              </button>
            </div>
          )}
          <div
            ref={scrollContainerRef}
            className="marketplace-panel__virtual-scroll"
          >
            <div className="marketplace-panel__virtual-inner" style={{ height: rowVirtualizer.getTotalSize() }}>
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const entries = listEntries.slice(vRow.index * COLUMN_COUNT, vRow.index * COLUMN_COUNT + COLUMN_COUNT);
                if (entries.length === 0) return null;
                return (
                  <div
                    key={vRow.index}
                    ref={rowVirtualizer.measureElement}
                    data-index={vRow.index}
                    className="mp-grid-row"
                    style={{ transform: `translateY(${vRow.start}px)` }}
                  >
                    {entries.map(({ source, plugin }) => (
                      <MarketplacePluginCard
                        key={`${source.sourceUrlOrPath}/${plugin.relativePath}`}
                        plugin={plugin}
                        busy={busy === `${source.sourceName}/${plugin.name}`}
                        onOpen={handleOpenDetail}
                        onInstall={handleInstall}
                        onUninstall={handleUninstall}
                        onUpdate={handleUpdate}
                        sourceRef={source}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : null}
      {listEntries.length === 0 && !showCategorizedOverview && !loading && sources.length > 0 && (
        <div className="marketplace-panel__empty">
          <WorkbenchWatermark surface="panel" compact subtitle="No matching plugins found" />
        </div>
      )}
      {loading && filtered.length === 0 && (
        <div data-testid="marketplace-loading-spinner">
          {categorized ? (
            <div className={styles.catalogSections}>
              {[0, 1].map((sectionIdx) => (
                <section key={sectionIdx} className={styles.catalogSection}>
                  <Skeleton width={sectionIdx === 0 ? 156 : 132} height={18} borderRadius={5} />
                  <SkeletonCardGrid
                    variant="catalog"
                    columns={2}
                    count={4}
                    label={localize("mcp.marketplace.loading", "Loading official marketplace")}
                  />
                </section>
              ))}
            </div>
          ) : (
            <SkeletonCardGrid
              variant="catalog"
              columns={2}
              count={6}
              label={localize("mcp.marketplace.loading", "Loading official marketplace")}
            />
          )}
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
