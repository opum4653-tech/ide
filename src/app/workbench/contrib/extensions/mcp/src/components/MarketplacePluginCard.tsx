/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useMemo, useState } from "react";
import { Check, Plus, RefreshCw, Server, Sparkles, Package, Puzzle, Trash2 } from "lucide-react";
import { localize } from "@app/nls";
import type { MarketplacePluginEntry, MarketplaceScanResult } from "@app/sharedTypes";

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

export function PluginAvatar({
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
      <FallbackIcon size={19} strokeWidth={1.75} />
    </div>
  );
}

export interface MarketplacePluginCardProps {
  plugin: MarketplacePluginEntry;
  sourceRef: MarketplaceScanResult;
  busy: boolean;
  onOpen: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
  onInstall: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
  onUninstall: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
  onUpdate: (source: MarketplaceScanResult, plugin: MarketplacePluginEntry) => void;
}

export const MarketplacePluginCard = memo(function MarketplacePluginCard({
  plugin,
  busy,
  onOpen,
  onInstall,
  onUninstall,
  onUpdate,
  sourceRef,
}: MarketplacePluginCardProps) {
  const installed = plugin.installStatus === "installed";
  return (
    <div
      className={`mp-plugin ${installed ? "mp-plugin--installed" : ""}`}
      role="button"
      tabIndex={0}
      aria-label={localize("mcp.marketplace.openDetails", "Open details for {0}", plugin.name)}
      data-testid={`mp-plugin-card-${plugin.relativePath}`}
      onClick={() => onOpen(sourceRef, plugin)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(sourceRef, plugin);
        }
      }}
    >
      <PluginAvatar
        iconUrl={plugin.iconUrl}
        homepage={plugin.homepage}
        name={plugin.name}
        hasMcp={plugin.hasMcp}
        skillCount={plugin.skillCount}
      />
      <div className="mp-plugin__main">
        <div className="mp-plugin__line mp-plugin__line--top">
          <span className="mp-plugin__name">{plugin.name}</span>
          {installed && (
            <span className="mp-plugin__badge mp-plugin__badge--installed">
              <Check size={10} /> {localize("mcp.detail.installedBadge", "Installed")}
            </span>
          )}
        </div>
        <div className="mp-plugin__line mp-plugin__line--desc">
          {plugin.description
            ? plugin.description
            : localize("mcp.marketplace.noDescription", "No description provided by the official source.")}
        </div>
      </div>
      <div
        className="mp-plugin__actions"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        {busy ? (
          <span className="mp-plugin__busy">{localize("mcp.marketplace.processing", "Processing…")}</span>
        ) : installed ? (
          <>
            {plugin.installedVersion && plugin.installedVersion !== plugin.version && (
              <button
                type="button"
                className="mp-plugin__btn mp-plugin__btn--icon mp-plugin__btn--update"
                onClick={() => onUpdate(sourceRef, plugin)}
                aria-label={localize("mcp.marketplace.updatePlugin", "Update {0}", plugin.name)}
                title={localize("mcp.marketplace.updateToVersion", "Update to v{0}", plugin.version ?? "")}
              >
                <RefreshCw size={15} />
              </button>
            )}
            <button
              type="button"
              className="mp-plugin__btn mp-plugin__btn--icon mp-plugin__btn--danger"
              onClick={() => onUninstall(sourceRef, plugin)}
              aria-label={localize("mcp.marketplace.uninstallPlugin", "Uninstall {0}", plugin.name)}
              title={localize("mcp.marketplace.uninstall", "Uninstall")}
            >
              <Trash2 size={15} />
            </button>
          </>
        ) : (
          <button
            type="button"
            className="mp-plugin__btn mp-plugin__btn--icon mp-plugin__btn--install"
            onClick={() => onInstall(sourceRef, plugin)}
            aria-label={localize("mcp.marketplace.installPlugin", "Install {0}", plugin.name)}
            title={localize("mcp.marketplace.installPlugin", "Install {0}", plugin.name)}
          >
            <Plus size={20} strokeWidth={1.75} />
          </button>
        )}
      </div>
    </div>
  );
});
