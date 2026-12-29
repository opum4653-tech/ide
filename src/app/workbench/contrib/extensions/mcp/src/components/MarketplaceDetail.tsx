/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, useState } from "react";
import { ArrowLeft, Check, ExternalLink, Plus, RefreshCw, Search as SearchIcon, Trash2 } from "lucide-react";
import { localize } from "@app/nls";
import { Button, WorkbenchWatermark } from "@app/primitives";
import type { MarketplacePluginEntry, MarketplaceScanResult } from "@app/sharedTypes";
import { PluginAvatar } from "./MarketplacePluginCard";

export interface MarketplaceDetailProps {
  source: MarketplaceScanResult;
  plugin: MarketplacePluginEntry;
  busy: boolean;
  onBack: () => void;
  onInstall: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
  onUninstall: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
  onUpdate: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
}

interface DetailRow {
  id: string;
  label: string;
  value: string;
  href?: string;
}

export function MarketplaceDetail({
  source,
  plugin,
  busy,
  onBack,
  onInstall,
  onUninstall,
  onUpdate,
}: MarketplaceDetailProps) {
  const [query, setQuery] = useState("");
  const installed = plugin.installStatus === "installed";
  const visibleVersion = installed && plugin.installedVersion ? plugin.installedVersion : plugin.version;
  const hasUpdate = installed && Boolean(plugin.version && plugin.installedVersion && plugin.version !== plugin.installedVersion);

  const rows = useMemo<DetailRow[]>(() => {
    const list: DetailRow[] = [];
    list.push({ id: "name", label: localize("mcp.detail.name", "Package name"), value: plugin.name });
    if (plugin.version) list.push({ id: "version", label: localize("mcp.detail.version", "Latest version"), value: `v${plugin.version}` });
    if (installed) {
      list.push({
        id: "installed",
        label: localize("mcp.detail.installed", "Installed"),
        value: plugin.installedVersion ? `v${plugin.installedVersion}` : localize("mcp.detail.installedYes", "Installed"),
      });
    }
    if (plugin.author) list.push({ id: "author", label: localize("mcp.detail.author", "Author"), value: plugin.author });
    if (plugin.category) list.push({ id: "category", label: localize("mcp.detail.category", "Category"), value: plugin.category });
    if (plugin.tags?.length) list.push({ id: "tags", label: localize("mcp.detail.tags", "Tags"), value: plugin.tags.join(", ") });
    list.push({ id: "source", label: localize("mcp.detail.source", "Marketplace source"), value: source.sourceName });
    list.push({ id: "sourceUrl", label: localize("mcp.detail.sourceLocation", "Source location"), value: source.sourceUrlOrPath, href: /^https?:\/\//i.test(source.sourceUrlOrPath) ? source.sourceUrlOrPath : undefined });
    if (source.refreshedAt) list.push({ id: "fetched", label: localize("mcp.detail.fetched", "Catalog refreshed"), value: source.refreshedAt });
    list.push({ id: "path", label: localize("mcp.detail.path", "Package path"), value: plugin.relativePath });
    if (plugin.homepage) list.push({ id: "homepage", label: localize("mcp.detail.homepage", "Homepage"), value: plugin.homepage, href: plugin.homepage });
    if (plugin.remoteUrl && plugin.remoteUrl !== plugin.homepage) {
      list.push({ id: "remote", label: localize("mcp.detail.remoteUrl", "Repository / package URL"), value: plugin.remoteUrl, href: plugin.remoteUrl });
    }
    if (plugin.remoteRef) list.push({ id: "ref", label: localize("mcp.detail.ref", "Pinned reference"), value: plugin.remoteRef });
    return list;
  }, [installed, plugin, source]);

  const contents = useMemo(() => {
    const parts: string[] = [];
    if (plugin.skillCount > 0) parts.push(localize("mcp.detail.skills", "{0} skills", plugin.skillCount));
    if (plugin.hasAgents) parts.push(localize("mcp.detail.agents", "Agent definitions"));
    if (plugin.hasHooks) parts.push(localize("mcp.detail.hooks", "Hooks"));
    if (plugin.hasMcp) parts.push(localize("mcp.detail.mcp", "MCP servers"));
    return parts;
  }, [plugin]);

  const q = query.trim().toLowerCase();
  const filteredRows = q
    ? rows.filter((row) => `${row.label} ${row.value}`.toLowerCase().includes(q))
    : rows;

  return (
    <div className="mp-detail" data-testid="marketplace-detail">
      <div className="mp-detail__toolbar">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leadingIcon={<ArrowLeft size={14} />}
          onClick={onBack}
          data-testid="marketplace-detail-back"
        >
          {localize("mcp.detail.back", "Back")}
        </Button>
      </div>

      <div className="mp-detail__hero">
        <PluginAvatar
          iconUrl={plugin.iconUrl}
          homepage={plugin.homepage}
          name={plugin.name}
          hasMcp={plugin.hasMcp}
          skillCount={plugin.skillCount}
        />
        <div className="mp-detail__intro">
          <h3 className="mp-detail__title">{plugin.name}</h3>
          <div className="mp-detail__subtitle">
            {visibleVersion ? `v${visibleVersion}` : ""}
            {plugin.author ? ` · ${plugin.author}` : ""}
            {` · ${source.sourceName}`}
          </div>
          {plugin.description && <p className="mp-detail__desc">{plugin.description}</p>}
          {installed && (
            <span className="mp-plugin__badge mp-plugin__badge--installed">
              <Check size={10} /> {localize("mcp.detail.installedBadge", "Installed")}
            </span>
          )}
        </div>
        <div className="mp-detail__actions">
          {installed ? (
            <>
              {hasUpdate && (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  leadingIcon={<RefreshCw size={14} />}
                  onClick={() => onUpdate(source, plugin)}
                  disabled={busy}
                >
                  {localize("mcp.detail.update", "Update to v{0}", plugin.version ?? "")}
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="md"
                leadingIcon={<Trash2 size={14} />}
                onClick={() => onUninstall(source, plugin)}
                disabled={busy}
              >
                {localize("mcp.marketplace.uninstall", "Uninstall")}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="md"
              leadingIcon={<Plus size={14} />}
              onClick={() => onInstall(source, plugin)}
              disabled={busy}
            >
              {busy ? localize("mcp.detail.installing", "Installing…") : localize("mcp.detail.install", "Install")}
            </Button>
          )}
        </div>
      </div>

      <div className="settings-section mp-detail__section">
        <h3 className="settings-group-heading">{localize("mcp.detail.overview", "Official Package Information")}</h3>
        <div className="mp-detail__search">
          <SearchIcon size={15} className="mp-detail__search-icon" aria-hidden="true" />
          <input
            type="text"
            className="mp-detail__search-input"
            placeholder={localize("mcp.detail.searchPlaceholder", "Search package details...")}
            aria-label={localize("mcp.detail.searchAria", "Search package details")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            data-testid="marketplace-detail-search"
          />
        </div>
        <div className="settings-group">
          {filteredRows.length === 0 ? (
            <div className="mp-detail__empty">
              <WorkbenchWatermark
                surface="panel"
                compact
                subtitle={localize("mcp.detail.noMatch", "No official fields match your search.")}
              />
            </div>
          ) : (
            filteredRows.map((row) => (
              <div key={row.id} className="settings-group__row" data-testid={`marketplace-detail-row-${row.id}`}>
                <div className="settings-group__info">
                  <div className="settings-group__title">{row.label}</div>
                </div>
                <div className="settings-group__control mp-detail__value">
                  {row.href ? (
                    <a href={row.href} target="_blank" rel="noreferrer" className="mp-detail__link">
                      <span className="mp-detail__link-text">{row.value}</span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  ) : (
                    <span>{row.value}</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {contents.length > 0 && (
        <div className="settings-section mp-detail__section">
          <h3 className="settings-group-heading">{localize("mcp.detail.contents", "Declared Contents")}</h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">{localize("mcp.detail.packageContents", "Package contents from source metadata")}</div>
                <div className="settings-group__desc">{contents.join(" · ")}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
