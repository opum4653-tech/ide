/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { localize } from "@app/nls";
import {
  PuzzlePieceIcon,
  SparklesIcon,
  SkillIcon,
  AgentToolIcon,
  McpIcon,
} from "@app/primitives/icons";
import { confirm } from "@app/platform/electronApi";
import { RefreshButton, SkeletonCardGrid } from "@app/primitives";
import { pluginsAction, pluginsList, reloadNinsorExtensions } from "@app/contract/ninsorAgentClient";
import { useAgentPaths } from "@app/shared/useAgentPaths";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import type { PluginEntry } from "@app/sharedTypes";

interface PluginsPanelProps {
  sessionId?: string;
  embedded?: boolean;
  onToast?: (msg: string) => void;
}

export function PluginsPanel({ sessionId, embedded = false, onToast }: PluginsPanelProps) {
  const agentPaths = useAgentPaths();
  const [plugins, setPlugins] = useState<PluginEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [reloadingPi, setReloadingPi] = useState(false);
  const pluginsVersion = useLiveStatusStore((s) => s.pluginsVersion);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await pluginsList(sessionId);
      setPlugins(resp.plugins ?? []);
    } catch (e) {
      onToast?.(localize("plugins.loadFailed", "Failed to load plugins: {0}", String(e).replace(/^Error:\s*/, "")));
    } finally {
      setLoading(false);
    }
  }, [sessionId, onToast]);

  const handleReloadPi = useCallback(async () => {
    setReloadingPi(true);
    try {
      await reloadNinsorExtensions();
      onToast?.(localize("plugins.ninsorAgentReloaded", "Pi extensions reloaded"));
      await reload();
    } catch (e) {
      onToast?.(localize("plugins.ninsorAgentReloadFailed", "Failed to reload Pi extensions: {0}", String(e).replace(/^Error:\s*/, "")));
    } finally {
      setReloadingPi(false);
    }
  }, [onToast, reload]);

  useEffect(() => {
    reload();
  }, [reload, pluginsVersion]);

  const handleToggle = useCallback(
    async (plugin: PluginEntry) => {
      setBusy(plugin.name);
      try {
        await pluginsAction(sessionId ?? "global", {
          type: plugin.enabled ? "disable" : "enable",
          pluginName: plugin.name,
        });
        onToast?.(plugin.enabled ? localize("plugins.disabledToast", 'Disabled "{0}"', plugin.name) : localize("plugins.enabledToast", 'Enabled "{0}"', plugin.name));
        reload();
      } catch (e) {
        onToast?.(localize("plugins.actionFailed", "Action failed: {0}", String(e).replace(/^Error:\s*/, "")));
      } finally {
        setBusy(null);
      }
    },
    [sessionId, onToast, reload],
  );

  const handleUninstall = useCallback(
    async (plugin: PluginEntry) => {
      if (!await confirm(localize("plugins.confirmUninstall", 'Uninstall "{0}"?', plugin.name), { tone: "danger" })) return;
      setBusy(plugin.name);
      try {
        await pluginsAction(sessionId ?? "global", {
          type: "uninstall",
          pluginName: plugin.name,
        });
        onToast?.(localize("plugins.uninstalledToast", 'Uninstalled "{0}"', plugin.name));
        reload();
      } catch (e) {
        onToast?.(localize("plugins.actionFailed", "Action failed: {0}", String(e).replace(/^Error:\s*/, "")));
      } finally {
        setBusy(null);
      }
    },
    [sessionId, onToast, reload],
  );

  const enabledCount = plugins.filter((p) => p.enabled).length;
  const trustedCount = plugins.filter((p) => p.trusted).length;

  return (
    <div className={`plugins-panel${embedded ? " plugins-panel--embedded" : ""}`}>
      <div className="plugins-panel__header">
        {!embedded && <h2 className="plugins-panel__title">{localize("plugins.title", "Plugins")}</h2>}
        <RefreshButton
          variant="unstyled"
          className="plugins-panel__action-btn"
          iconSize="sm"
          onRefresh={reload}
          loading={loading}
          disabled={loading}
          title={localize("common.refresh", "Refresh")}
        >
          {" "}{localize("common.refresh", "Refresh")}
        </RefreshButton>
        <RefreshButton
          variant="unstyled"
          className="plugins-panel__action-btn"
          iconSize="sm"
          onRefresh={handleReloadPi}
          loading={reloadingPi}
          disabled={reloadingPi}
          title={localize("plugins.reloadNinsorTitle", "Reload current Pi extensions")}
        >
          {" "}{reloadingPi ? localize("plugins.reloading", "Reloading…") : localize("plugins.reloadPi", "Reload Pi")}
        </RefreshButton>
      </div>

      <div className="plugins-panel__stats">
        {localize("plugins.stats", "{0} plugins · {1} enabled · {2} trusted", plugins.length, enabledCount, trustedCount)}
      </div>

      <div className="plugins-panel__list">
        {plugins.length === 0 && !loading && (
          <div className="plugins-panel__empty">
            <PuzzlePieceIcon size="xl" color="var(--wb-text-tertiary)" />
            <p>{localize("plugins.emptyTitle", "No plugins installed.")}</p>
            <p className="plugins-panel__hint">
              Install plugins from the Marketplace tab, or place plugins in <code>{agentPaths.plugins}/</code>.
            </p>
          </div>
        )}
        {plugins.map((p) => (
          <div
            key={p.id ?? p.name}
            className={`plugins-panel__item ${p.enabled ? "" : "plugins-panel__item--muted"}`}
          >
            <div className="plugins-panel__item-icon">
              <PuzzlePieceIcon size="md" />
            </div>
            <div className="plugins-panel__item-content">
              <div className="plugins-panel__item-name">
                {p.name}
                {p.version && (
                  <span className="plugins-panel__version">v{p.version}</span>
                )}
                <span className={`plugins-panel__scope plugins-panel__scope--${p.scope}`}>
                  {scopeLabel(p.scope)}
                </span>
                {!p.trusted && (
                  <span className="plugins-panel__warn">{localize("plugins.untrusted", "Untrusted")}</span>
                )}
              </div>
              {p.description && (
                <div className="plugins-panel__item-desc">{p.description}</div>
              )}
              <div className="plugins-panel__item-meta">
                {p.skillCount !== undefined && p.skillCount > 0 && (
                  <span title={localize("plugins.meta.skills", "Skills")}><SkillIcon size="sm" /> {p.skillCount}</span>
                )}
                {p.agentCount !== undefined && p.agentCount > 0 && (
                  <span title={localize("plugins.meta.assistants", "Assistants")}><AgentToolIcon size="sm" /> {p.agentCount}</span>
                )}
                {p.mcpServerCount !== undefined && p.mcpServerCount > 0 && (
                  <span title="MCP"><McpIcon size="sm" /> {p.mcpServerCount}</span>
                )}
                {p.hookCount !== undefined && p.hookCount > 0 && (
                  <span title="Hooks"><SparklesIcon size="sm" /> {p.hookCount}</span>
                )}
                {p.marketplaceSource && (
                  <span className="plugins-panel__source">{p.marketplaceSource}</span>
                )}
              </div>
            </div>
            <div className="plugins-panel__item-actions">
              <button
                className={`plugins-panel__toggle ${p.enabled ? "plugins-panel__toggle--on" : ""}`}
                onClick={() => handleToggle(p)}
                disabled={busy === p.name}
                title={p.enabled ? localize("common.disable", "Disable") : localize("common.enable", "Enable")}
              >
                {busy === p.name ? "…" : p.enabled ? localize("plugins.enabled", "Enabled") : localize("plugins.disabled", "Disabled")}
              </button>
              <button
                className="mp-plugin__btn mp-plugin__btn--danger"
                onClick={() => void handleUninstall(p)}
                disabled={busy === p.name}
                title={localize("mcp.marketplace.uninstall", "Uninstall")}
              >
                {localize("mcp.marketplace.uninstall", "Uninstall")}
              </button>
            </div>
          </div>
        ))}
        {loading && plugins.length === 0 && (
          <SkeletonCardGrid
            variant="row"
            count={4}
            label={localize("plugins.loading", "Loading installed plugins")}
          />
        )}
      </div>
    </div>
  );
}

function scopeLabel(scope?: string): string {
  switch (scope) {
    case "user":
      return localize("plugins.scope.user", "User");
    case "project":
      return localize("plugins.scope.project", "Project");
    case "config":
      return localize("plugins.scope.config", "Config");
    case "cli":
      return localize("plugins.scope.cli", "CLI");
    default:
      return scope ?? "";
  }
}
