/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { localize } from "@app/nls";
import { product } from "@app/product";
import {
  PuzzlePieceIcon,
  RefreshCwIcon,
} from "@app/primitives/icons";
import {
  agentGetStoredPluginState,
  agentPluginInventory,
  agentDeepSeekCordisSnapshot,
  agentResourceInventory,
  agentOnPluginEvent,
  agentSessionEventLog,
  agentReloadPlugin,
  agentResetPluginState,
  agentSetPluginEnabled,
  agentUpdatePluginConfig,
  agentProfilePackages,
  agentInstallProfilePackage,
  agentRemoveProfilePackage,
  agentInstallDefaultNinsorPackages,
  agentHashContent,
  type AppPluginStateSnapshot,
  type AppPluginStatus,
  type AppSessionEventRecord,
  type AppProfilePackage,
  type AppResourceInventory,
} from "@app/contract/ninsorAgentClient";
import { openOne } from "@app/platform/electronApi";
import {
  useMainPluginInventory,
  usePluginSnapshot,
  usePluginReadiness,
  useRendererContributions,
} from "@/lib/runtime/rendererPluginRuntime";
import type { RendererContribution } from "@app/rendererHost";
import { DevPluginsHint } from "../extensions/DevPluginsHint";

interface AppPluginPanelProps {
   
  onToast?: (msg: string) => void;
}

const STATUS_COLORS: Record<AppPluginStatus["state"], string> = {
  pending: "var(--wb-text-weak)",
  loaded: "var(--wb-status-success)",
  disabled: "var(--wb-text-weak)",
  failed: "var(--wb-status-error)",
  unloaded: "var(--wb-text-weak)",
};

function formatTimestamp(value: string): string {
  return new Date(value).toLocaleTimeString();
}

function isObservablePluginEvent(type: string): boolean {
  return type.startsWith("plugin/") || type.startsWith("hook/") || type.startsWith("deepseek-cordis/");
}

function eventSummary(entry: AppSessionEventRecord): string | undefined {
  if (!entry.payload || typeof entry.payload !== "object") return undefined;
  const payload = entry.payload as Record<string, unknown>;
  if (typeof payload.systemMessage === "string") return payload.systemMessage;
  if (typeof payload.stopReason === "string") return payload.stopReason;
  if (typeof payload.error === "string") return payload.error;
  return undefined;
}

function normalizeResourceInventory(value: Partial<AppResourceInventory>): AppResourceInventory {
  return {
    extensions: [],
    agents: [],
    skills: [],
    prompts: [],
    themes: [],
    hooks: [],
    diagnostics: [],
    ...value,
  };
}

export function AppPluginPanel({ onToast }: AppPluginPanelProps) {
   
  const [inventoryRevision, setInventoryRevision] = useState(0);
  const inventory = useMainPluginInventory(inventoryRevision);
  const readiness = usePluginReadiness(inventoryRevision);
  const pluginSnapshot = usePluginSnapshot(inventoryRevision);
  const [deepSeekCordis, setDeepSeekCordis] = useState<{ disposed: boolean; plugins: Array<{ state: string }>; services: string[]; capabilities: Array<{ service: string; methods: string[] }> } | null>(null);
  const snapshot = [...inventory.entries, ...inventory.ninsorAgentExtensions].map((entry) => ({
    ...entry,
    kind: entry.kind ?? "cordis",
  }));
  const sidebarContribs = useRendererContributions("sidebar");
  const composerContribs = useRendererContributions("composer");
  const [refreshing, setRefreshing] = useState(false);
  const [installingDefaultPi, setInstallingDefaultPi] = useState(false);
  const [stored, setStored] = useState<AppPluginStateSnapshot | null>(null);
  const [profilePackages, setProfilePackages] = useState<AppProfilePackage[]>([]);
  const [resources, setResources] = useState<AppResourceInventory>({ extensions: [], agents: [], skills: [], prompts: [], themes: [], hooks: [], diagnostics: [] });
  const [packageSource, setPackageSource] = useState("");
  const [installingSource, setInstallingSource] = useState(false);

  const [packageHashes, setPackageHashes] = useState<Record<string, string>>({});

  const [marketplaceSearchTerm, setMarketplaceSearchTerm] = useState("");
  const providers = useMemo(() => [...(inventory.providers ?? [])].sort((a, b) => a.id.localeCompare(b.id)), [inventory.providers]);

  const filteredPackages = useMemo(() => {
    const term = marketplaceSearchTerm.trim().toLowerCase();
    if (!term) return profilePackages;
    return profilePackages.filter((item) => {
      const namespaceString = item.manifest.namespaces.join(" ").toLowerCase();
      return (
        item.name.toLowerCase().includes(term) ||
        (item.version?.toLowerCase().includes(term) ?? false) ||
        namespaceString.includes(term)
      );
    });
  }, [profilePackages, marketplaceSearchTerm]);

  useEffect(() => {
    if (profilePackages.length === 0) {
      setPackageHashes({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      profilePackages.map(async (item) => {
        try {
          const content = JSON.stringify(item.manifest);
          const result = await agentHashContent(content);
          return { name: item.name, hash: result.hash };
        } catch {
          return { name: item.name, hash: null };
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const entry of entries) {
        if (entry.hash) next[entry.name] = entry.hash;
      }
      setPackageHashes(next);
    });
    return () => {
      cancelled = true;
    };
  }, [profilePackages]);

  const refreshStored = async () => {
    try {
      setStored(await agentGetStoredPluginState());
    } catch (error) {
      onToast?.(localize("mcp.pluginPanel.loadPersistedFailed", "Failed to read persisted state: {0}", String(error).replace(/^Error:\s*/, "")));
    }
  };

  useEffect(() => {
    void refreshStored();
    void agentDeepSeekCordisSnapshot().then((value) => setDeepSeekCordis(value as typeof deepSeekCordis)).catch(() => undefined);
    void agentProfilePackages().then(setProfilePackages).catch(() => undefined);
    void agentResourceInventory().then((value) => setResources(normalizeResourceInventory(value))).catch(() => undefined);
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const inventory = await agentPluginInventory();
      void agentDeepSeekCordisSnapshot().then((value) => setDeepSeekCordis(value as typeof deepSeekCordis)).catch(() => undefined);
      setInventoryRevision((revision) => revision + 1);
      await refreshStored();
      setProfilePackages(await agentProfilePackages());
      setResources(normalizeResourceInventory(await agentResourceInventory()));

      onToast?.(localize("mcp.pluginPanel.refreshedCount", "Refreshed {0} plugin packages", inventory.entries.length + inventory.ninsorAgentExtensions.length + inventory.packages.length));
    } catch (error) {
      onToast?.(localize("mcp.pluginPanel.refreshFailed", "Refresh failed: {0}", String(error).replace(/^Error:\s*/, "")));
    } finally {
      setRefreshing(false);
    }
  };

  const handleInstallDefaultPi = async (force: boolean) => {
    if (installingDefaultPi) return;
    setInstallingDefaultPi(true);
    try {
      const results = await agentInstallDefaultNinsorPackages({ force });
      const installed = results.filter((entry) => entry.status === "installed");
      const skipped = results.filter((entry) => entry.status === "skipped");
      const failed = results.filter((entry) => entry.status === "failed");
      onToast?.(
        localize("mcp.pluginPanel.defaultNinsorSummary", "Default Pi bundle: installed={0} skipped={1} failed={2}", installed.length, skipped.length, failed.length) +
        (failed.length
          ? localize("mcp.pluginPanel.defaultNinsorFailedDetail", " (failed: {0})", failed.map((entry) => `${entry.spec}: ${entry.error ?? "unknown"}`).join("; "))
          : ""),
      );
      await refreshStored();
      setProfilePackages(await agentProfilePackages());
    } catch (error) {
      onToast?.(localize("mcp.pluginPanel.defaultNinsorInstallFailed", "Default Pi bundle install failed: {0}", String(error).replace(/^Error:\s*/, "")));
    } finally {
      setInstallingDefaultPi(false);
    }
  };

  const defaultNinsorPackagesInstalled = useMemo(() => {
    if (!profilePackages.length) return false;
    const names = new Set(profilePackages.map((entry) => entry.name));
    return ["pi-context-prune", "pi-mcp-adapter", "pi-web-access", "pi-goal", "pi-plan-mode", "pi-subagents"].some((name) => names.has(name));
  }, [profilePackages]);

  const handleInstallPackage = async () => {
    const sourcePath = await openOne({ directory: true, multiple: false, title: localize("mcp.pluginPanel.selectPackageDir", "Select profile package directory") });
    if (!sourcePath) return;
    try {
      const installed = await agentInstallProfilePackage(sourcePath);
      setProfilePackages(await agentProfilePackages());
      onToast?.(localize("mcp.pluginPanel.installedPackage", "Installed profile package \"{0}\"", installed.name));
    } catch (error) {
      onToast?.(localize("mcp.pluginPanel.installFailed", "Install failed: {0}", String(error).replace(/^Error:\s*/, "")));
    }
  };

  const handleInstallPackageSource = async () => {
    const source = packageSource.trim();
    if (!source || installingSource) return;
    setInstallingSource(true);
    try {
      const installed = await agentInstallProfilePackage(source.trim());
      setProfilePackages(await agentProfilePackages());
      setPackageSource("");
      onToast?.(localize("mcp.pluginPanel.installedPackage", "Installed profile package \"{0}\"", installed.name));
    } catch (error) {
      onToast?.(localize("mcp.pluginPanel.installFailed", "Install failed: {0}", String(error).replace(/^Error:\s*/, "")));
    } finally {
      setInstallingSource(false);
    }
  };

  const handleRemovePackage = async (name: string) => {
    try {
      await agentRemoveProfilePackage(name);
      setProfilePackages(await agentProfilePackages());
      onToast?.(localize("mcp.pluginPanel.removedPackage", "Removed profile package \"{0}\"", name));
    } catch (error) {
      onToast?.(localize("mcp.pluginPanel.removeFailed", "Remove failed: {0}", String(error).replace(/^Error:\s*/, "")));
    }
  };

  const handleToggle = async (id: string, enabled: boolean) => {
    try {
      const next = await agentSetPluginEnabled(id, enabled);
      onToast?.(enabled
        ? localize("mcp.pluginPanel.enabledPlugin", "Enabled \"{0}\"", id)
        : localize("mcp.pluginPanel.disabledPlugin", "Disabled \"{0}\"", id));
      if (!next) onToast?.(localize("mcp.pluginPanel.pluginNotFound", "Plugin {0} not found", id));
    } catch (error) {
      onToast?.(localize("mcp.pluginPanel.actionFailed", "Action failed: {0}", String(error).replace(/^Error:\s*/, "")));
    }
  };

  const handleReload = async (id: string) => {
    try {
      await agentReloadPlugin(id);
      onToast?.(localize("mcp.pluginPanel.reloadedPlugin", "Reloaded \"{0}\"", id));
    } catch (error) {
      onToast?.(localize("mcp.pluginPanel.reloadFailed", "Reload failed: {0}", String(error).replace(/^Error:\s*/, "")));
    }
  };

  const handleReset = async (id: string) => {
    try {
      const next = await agentResetPluginState(id);
      setStored(next);
      onToast?.(localize("mcp.pluginPanel.clearedOverride", "Cleared persisted override for \"{0}\"", id));
    } catch (error) {
      onToast?.(localize("mcp.pluginPanel.clearFailed", "Clear failed: {0}", String(error).replace(/^Error:\s*/, "")));
    }
  };

  const handleConfigSave = async (id: string, config: unknown): Promise<string | undefined> => {
    try {
      await agentUpdatePluginConfig(id, config);
      await refreshStored();
      setInventoryRevision((revision) => revision + 1);
      onToast?.(localize("mcp.pluginPanel.savedConfig", "Saved configuration for \"{0}\"", id));
      return undefined;
    } catch (error) {

      return localize("mcp.pluginPanel.saveFailed", "Save failed: {0}", String(error).replace(/^Error:\s*/, ""));
    }
  };

  const [recentEvents, setRecentEvents] = useState<AppSessionEventRecord[]>([]);
  useEffect(() => {
    let cancelled = false;
    void agentSessionEventLog({ limit: 2000 }).then((history) => {
      if (cancelled) return;
      setRecentEvents(
        history
          .filter((event) => isObservablePluginEvent(event.type))
          .slice(-10)
          .map((event) => event),
      );
    });
    const unlistenPromise = agentOnPluginEvent((event) => {
      if (event.type.startsWith("deepseek-cordis/") || event.type.startsWith("profile/") || event.type.startsWith("pi/")) {
        void agentDeepSeekCordisSnapshot().then((value) => setDeepSeekCordis(value as typeof deepSeekCordis)).catch(() => undefined);
        void agentResourceInventory().then((value) => setResources(normalizeResourceInventory(value))).catch(() => undefined);
      }
      if (!isObservablePluginEvent(event.type)) return;
      setRecentEvents((prev) => {
        const next = event.sequence && event.timestamp
          ? [...prev, event as AppSessionEventRecord]
          : prev;
        return next.length > 10 ? next.slice(next.length - 10) : next;
      });
    });
    return () => {
      cancelled = true;
      void unlistenPromise.then((unlisten) => unlisten());
    };
  }, []);

  const sortedPlugins = useMemo(
    () => [...snapshot].sort((a, b) => a.name.localeCompare(b.name)),
    [snapshot],
  );

  return (
    <div className="app-plugin-panel">
      <DevPluginsHint />
      {null}
      <div className="app-plugin-panel__cross-link" role="note">
        <span className="app-plugin-panel__cross-link-icon" aria-hidden="true">π</span>
        <span className="app-plugin-panel__cross-link-text">
          {localize("mcp.pluginPanel.crossLinkSummary", "Unified view of the App plugin host, Cordis services, and pi profile.ninsorAgentExtensions. Switch to the \"Plugins\" tab for legacy pi x.ai/plugins (enable/disable).")}
        </span>
        <a
          href="https://github.com/louloulin/App/blob/main/docs/PI-PRIORITY.md"
          target="_blank"
          rel="noreferrer"
          className="app-plugin-panel__cross-link-doc"
        >
          {localize("mcp.pluginPanel.ninsorAgentPriorityDoc", "Pi Priority Docs")}
        </a>
      </div>
      <header className="panel-header">
        <div className="panel-header__title">
          <PuzzlePieceIcon />
          <h3>{localize("mcp.pluginPanel.title", "App Plugins")}</h3>
        </div>
        <button
          type="button"
          className="panel-header__refresh"
          onClick={handleRefresh}
          disabled={refreshing}
        >
          <RefreshCwIcon className={refreshing ? "spin" : ""} />
          {refreshing ? localize("mcp.pluginPanel.refreshing", "Refreshing...") : localize("mcp.pluginPanel.refresh", "Refresh")}
        </button>
        <button
          type="button"
          className="panel-header__default-pi"
          onClick={() => void handleInstallDefaultPi(false)}
          disabled={installingDefaultPi || defaultNinsorPackagesInstalled}
          title={defaultNinsorPackagesInstalled
            ? localize("mcp.pluginPanel.defaultNinsorAlreadyInstalled", "Default Pi bundle is already installed")
            : localize("mcp.pluginPanel.defaultNinsorTitle", "Install the 6 E2E-verified Pi packages (pi-context-prune / pi-mcp-adapter / pi-web-access / pi-goal / pi-plan-mode / pi-subagents)")}
          data-testid="app-plugin-install-default-pi"
        >
          {installingDefaultPi
            ? localize("mcp.pluginPanel.installingDefaultPi", "Installing default Pi bundle...")
            : defaultNinsorPackagesInstalled
              ? localize("mcp.pluginPanel.defaultNinsorEnabled", "Default Pi bundle enabled")
              : localize("mcp.pluginPanel.enableDefaultPi", "Enable default Pi bundle")}
        </button>
      </header>

      <section className="panel-section">
        <h4>{localize("mcp.pluginPanel.runtimeReadiness", "Runtime Readiness")}</h4>
        <p className="panel-section__hint" data-testid="app-plugin-readiness">
          {readiness.phase} · generation {readiness.generation} · Main {readiness.main.loaded} loaded / {readiness.main.pending} pending / {readiness.main.failed} failed · Pi {readiness.pi.loaded} loaded / {readiness.pi.pending} pending / {readiness.pi.failed} failed
          {readiness.error ? ` · ${readiness.error}` : ""}
        </p>
        {pluginSnapshot && (
          <p className="panel-section__hint" data-testid="app-plugin-consistency">
            {localize(
              "mcp.pluginPanel.consistency",
              "Cross-process consistency: {0} · {1} profile packages · {2} missing surfaces",
              pluginSnapshot.consistency.complete ? localize("mcp.pluginPanel.complete", "Complete") : localize("mcp.pluginPanel.pending", "Pending"),
              pluginSnapshot.packages.length,
              pluginSnapshot.consistency.issues.length,
            )}
          </p>
        )}
        <p className="panel-section__hint" data-testid="deepseek-cordis-runtime">
          {localize(
            "mcp.pluginPanel.cordisRuntime",
            "DeepSeek Cordis: {0}",
            deepSeekCordis
              ? deepSeekCordis.disposed
                ? localize("mcp.pluginPanel.disposed", "Disposed")
                : localize("mcp.pluginPanel.isolatedRunning", "Running isolated")
              : localize("mcp.pluginPanel.notEnabled", "Not enabled"),
          )}
          {deepSeekCordis ? ` · ${deepSeekCordis.plugins.filter((plugin) => plugin.state === "active").length} active plugins · ${deepSeekCordis.services.length} services · ${deepSeekCordis.capabilities.length} capabilities` : ""}
        </p>
      </section>

      <section className="panel-section">
        <h4>{localize("mcp.pluginPanel.profilePackagesHeading", "Profile packages ({0})", profilePackages.length)}</h4>
        <p className="panel-section__hint">
          {localize("mcp.pluginPanel.profilePackagesHint", "Install a DeepSeek Harness bundle, renderer client, or Pi package from a local directory, npm, git, tarball, or file source. Main and Renderer plugins reload automatically after installation.")}
        </p>
        <button type="button" className="plugin-list__reload" onClick={() => void handleInstallPackage()}>
          {localize("mcp.pluginPanel.installLocalPackage", "Install Local Package")}
        </button>
        <div className="plugin-list__source-install">
          <input
            aria-label={localize("mcp.pluginPanel.packageSourceAria", "Package source")}
            value={packageSource}
            onChange={(event) => setPackageSource(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleInstallPackageSource();
            }}
            placeholder={localize("mcp.pluginPanel.packageSourcePlaceholder", "npm / git / tarball / file source")}
          />
          <button
            type="button"
            className="plugin-list__reload"
            onClick={() => void handleInstallPackageSource()}
            disabled={!packageSource.trim() || installingSource}
          >
            {installingSource
              ? localize("mcp.pluginPanel.installingSource", "Installing...")
              : localize("mcp.pluginPanel.installSource", "Install source")}
          </button>
        </div>
        {null}
        <div className="plugin-list__search">
          <input
            aria-label={localize("mcp.pluginPanel.searchPackagesAria", "Search packages")}
            data-testid="marketplace-search-input"
            placeholder={localize("mcp.pluginPanel.searchPackagesPlaceholder", "Search package name, version, namespace...")}
            value={marketplaceSearchTerm}
            onChange={(event) => setMarketplaceSearchTerm(event.target.value)}
          />
          {marketplaceSearchTerm && (
            <button
              type="button"
              className="plugin-list__reload"
              data-testid="marketplace-search-clear"
              onClick={() => setMarketplaceSearchTerm("")}
            >
              {localize("mcp.pluginPanel.clearSearch", "Clear")}
            </button>
          )}
        </div>
        {marketplaceSearchTerm && (
          <p className="panel-section__hint" data-testid="marketplace-search-count">
            {localize("mcp.pluginPanel.matchedCount", "Matched {0} / {1} packages", filteredPackages.length, profilePackages.length)}
          </p>
        )}
        <ul className="plugin-list">
          {filteredPackages.map((item) => (
            <li className="plugin-list__row" key={item.name} data-testid={`profile-package-row-${item.name}`}>
              <span className="plugin-list__id">{item.name}</span>
              <span className="plugin-list__name">{item.version ?? localize("mcp.pluginPanel.localVersion", "Local")}</span>
              <span className="plugin-list__kind">
                {[
                  item.pi ? "Pi" : null,
                  item.client ? "Renderer" : null,
                  item.remote ? "Remote" : null,
                  item.typert ? "Typert" : null,
                  item.cordis ? "Cordis" : null,
                  item.bundle ? "Bundle" : null,
                ].filter(Boolean).join(" · ") || "Package"}
              </span>
              <span className="plugin-list__hint">
                {localize(
                  "mcp.pluginPanel.unifiedContract",
                  "Unified contract {0} · {1}",
                  item.manifest.schema,
                  item.manifest.namespaces.join(" / ") || localize("mcp.pluginPanel.noNamespace", "No namespace"),
                )}
                {item.manifest.missing.length > 0
                  ? localize("mcp.pluginPanel.missingSurfaces", " · Unloaded {0}", item.manifest.missing.join(", "))
                  : localize("mcp.pluginPanel.loadedSurfaces", " · Declared surfaces loaded")}
              </span>
              <span className="plugin-list__state">
                {item.listed
                  ? localize("mcp.pluginPanel.mounted", "Mounted")
                  : item.pi
                    ? localize("mcp.pluginPanel.ninsorAgentAutoDiscovered", "Pi auto-discovered")
                    : localize("mcp.pluginPanel.unmounted", "Unmounted")}
                {item.health === "degraded"
                  ? localize("mcp.pluginPanel.dependencyErrorCount", " · Dependency issues {0}", item.dependencies.filter((dependency) => dependency.health !== "ok").length)
                  : localize("mcp.pluginPanel.healthy", " · Healthy")}
              </span>
              {item.dependencies.some((dependency) => dependency.health !== "ok") ? (
                <span className="plugin-list__hint">
                  {item.dependencies
                    .filter((dependency) => dependency.health !== "ok")
                    .map((dependency) => dependency.message)
                    .join("; ")}
                </span>
              ) : null}
              {null}
              <span
                className="plugin-list__hash"
                data-testid={`plugin-hash-${item.name}`}
                title={packageHashes[item.name] ? `sha256 digest of ${item.name} manifest` : "computing..."}
              >
                {packageHashes[item.name]
                  ? `${packageHashes[item.name].slice(0, 12)}…`
                  : "—"}
              </span>
              <button type="button" className="plugin-list__reset" onClick={() => void handleRemovePackage(item.name)}>Remove</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel-section" data-testid="app-pi-resource-inventory">
        <h4>{localize("mcp.pluginPanel.ninsorAgentResourcesHeading", "Pi Native Resources ({0})", resources.extensions.length + resources.skills.length + resources.prompts.length + resources.themes.length + resources.agents.length + resources.hooks.length)}</h4>
        <p className="panel-section__hint">
          {localize("mcp.pluginPanel.ninsorAgentResourcesHint", "Loaded by Pi DefaultResourceLoader; extensions, skills, agents, prompts, themes, and managed hooks share the same profile resource graph.")}
        </p>
        <div className="plugin-list__state">
          Extensions {resources.extensions.length} · Skills {resources.skills.length} · Agents {resources.agents.length} · Prompts {resources.prompts.length} · Themes {resources.themes.length} · Hooks {resources.hooks.length}
          {resources.diagnostics.length ? ` · Diagnostics ${resources.diagnostics.length}` : ""}
        </div>
        {resources.extensions.length ? (
          <ul className="plugin-list" data-testid="app-pi-extension-inventory">
            {resources.extensions.map((extension) => (
              <li className="plugin-list__row" key={`${extension.id}:${extension.path}`}>
                <span className="plugin-list__dot" style={{ backgroundColor: extension.health === "failed" ? STATUS_COLORS.failed : extension.state === "disabled" ? STATUS_COLORS.disabled : STATUS_COLORS.loaded }} />
                <span className="plugin-list__id">{extension.id}</span>
                <span className="plugin-list__name">{extension.name}</span>
                <span className="plugin-list__kind">Pi Extension · {extension.mode ?? "native"}</span>
                <span className="plugin-list__state">
                  {extension.state} · {extension.commandCount} commands · {extension.toolCount} tools
                  {extension.sourceScope ? ` · ${extension.sourceScope}` : ""}
                  {extension.packageName ? ` · ${extension.packageName}` : ""}
                  {extension.version ? `@${extension.version}` : ""}
                  {extension.disabledReason ? ` · ${extension.disabledReason}` : ""}
                </span>
                {extension.error || extension.diagnostics?.length ? <span className="plugin-list__error">{extension.error ?? extension.diagnostics?.join("; ")}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {resources.diagnostics.length ? (
          <ul className="event-log">
            {resources.diagnostics.slice(0, 5).map((diagnostic, index) => (
              <li key={`${diagnostic.path ?? diagnostic.type}-${index}`}>
                <span className="event-log__type">{diagnostic.type}</span>
                <span className="event-log__time">{diagnostic.message}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {resources.hooks.length ? (
          <ul className="plugin-list" data-testid="app-hook-inventory">
            {resources.hooks.map((hook) => (
              <li className="plugin-list__row" key={`${hook.packageName}:${hook.packageRoot}`}>
                <span className="plugin-list__dot" style={{ backgroundColor: hook.diagnostics.some((item) => item.level === "error") ? STATUS_COLORS.failed : STATUS_COLORS.loaded }} />
                <span className="plugin-list__id">{hook.packageName}</span>
                <span className="plugin-list__kind">Hook · {hook.dialect}</span>
                <span className="plugin-list__state">{hook.points.join(" · ") || localize("mcp.pluginPanel.noHookPoints", "No active event points")}</span>
                {hook.diagnostics.length ? <span className="plugin-list__error">{localize("mcp.pluginPanel.diagnosticsCount", "Diagnostics {0}", hook.diagnostics.length)}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="panel-section">
        <h4>{localize("mcp.pluginPanel.rendererPluginsHeading", "Renderer Plugins ({0})", inventory.renderers.length)}</h4>
        <p className="panel-section__hint">
          {localize("mcp.pluginPanel.rendererPluginsHint", "Discovered via dsh.client / app.client declarations and loaded into the App renderer by dependency graph.")}
        </p>
        <ul className="plugin-list" data-testid="app-renderer-plugin-list">
          {inventory.renderers.map((renderer) => (
            <li className="plugin-list__row" key={renderer.id} data-testid={`renderer-plugin-row-${renderer.id}`}>
              <span className="plugin-list__dot" style={{ backgroundColor: renderer.disabled ? STATUS_COLORS.disabled : STATUS_COLORS.loaded }} />
              <span className="plugin-list__id">{renderer.id}</span>
              <span className="plugin-list__name">{renderer.name}</span>
              <span className="plugin-list__kind">Renderer</span>
              <span className="plugin-list__state">{renderer.disabled ? "disabled" : "discovered"}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel-section">
        <h4>{localize("mcp.pluginPanel.ninsorAgentProvidersHeading", "Pi Model Providers ({0})", providers.length)}</h4>
        <p className="panel-section__hint">
          {localize("mcp.pluginPanel.ninsorAgentProvidersHint", "Providers are managed by the Pi Runtime; App displays source attribution without exposing keys. Extension registrations update automatically on profile reload.")}
        </p>
        <ul className="plugin-list" data-testid="app-provider-inventory">
          {providers.length ? providers.map((provider) => (
            <li className="plugin-list__row" key={provider.id} data-testid={`app-provider-row-${provider.id}`}>
              <span className="plugin-list__dot" style={{ backgroundColor: provider.source === "pi-extension" ? STATUS_COLORS.loaded : STATUS_COLORS.disabled }} />
              <span className="plugin-list__id">{provider.id}</span>
              <span className="plugin-list__kind">
                {provider.source === "pi-extension"
                  ? localize("mcp.pluginPanel.providerSourcePi", "Pi Extension")
                  : provider.source === "user-config"
                    ? localize("mcp.pluginPanel.providerSourceUser", "User Config")
                    : localize("mcp.pluginPanel.providerSourceBuiltin", "Built-in")}
              </span>
              <span className="plugin-list__state" title={provider.extensionPath}>{provider.extensionPath ?? "Runtime catalog"}</span>
            </li>
          )) : <li className="plugin-list__empty">{localize("mcp.pluginPanel.noProviders", "No registered providers")}</li>}
        </ul>
      </section>

      <section className="panel-section">
        <h4>{localize("mcp.pluginPanel.persistentTerminalsHeading", "Persistent Terminals ({0})", inventory.terminals?.sessionCount ?? 0)}</h4>
        <p className="panel-section__hint">
          {localize("mcp.pluginPanel.persistentTerminalsHint", "The DeepSeek Harness terminal service provides owner isolation via Pi AgentSession; backends load and unload with profile plugins.")}
        </p>
        <ul className="plugin-list" data-testid="app-terminal-inventory">
          {(inventory.terminals?.backends ?? []).length ? (inventory.terminals?.backends ?? []).map((backend) => (
            <li className="plugin-list__row" key={backend}>
              <span className="plugin-list__dot" style={{ backgroundColor: STATUS_COLORS.loaded }} />
              <span className="plugin-list__id">{backend}</span>
              <span className="plugin-list__kind">PTY backend</span>
              <span className="plugin-list__state">registered</span>
            </li>
          )) : <li className="plugin-list__empty">{localize("mcp.pluginPanel.noTerminalBackends", "No registered terminal backends")}</li>}
        </ul>
      </section>

      <section className="panel-section">
        <h4>{localize("mcp.pluginPanel.agentPluginsHeading", "Agent Plugins ({0})", sortedPlugins.length)}</h4>
        <p className="panel-section__hint">
          {localize("mcp.pluginPanel.agentPluginsHint", "Cordis plugins are managed by HarnessPluginLoader; Pi extensions are transactionally reloaded via session reload.")}
        </p>
        <ul className="plugin-list" data-testid="app-plugin-list">
          {sortedPlugins.map((plugin) => {
            const override = plugin.kind === "pi"
              ? stored?.ninsorAgentExtensions?.[plugin.id]
              : stored?.overrides[plugin.id];
            return (
              <PluginRow
                key={plugin.id}
                plugin={plugin}
                onToggle={handleToggle}
                onReload={handleReload}
                onReset={handleReset}
                onConfigSave={handleConfigSave}
                saved={override ? { ...override, updatedAt: stored!.updatedAt } : null}
              />
            );
          })}
        </ul>
      </section>

      <section className="panel-section">
        <h4>{localize("mcp.pluginPanel.rendererContribsHeading", "Renderer Contributions (sidebar {0} / composer {1})", sidebarContribs.length, composerContribs.length)}</h4>
        <p className="panel-section__hint">
          {localize("mcp.pluginPanel.rendererContribsHint", "Registered via @app/rendererHost and consumed by useRendererContributions().")}
        </p>
        <ul className="contribution-list" data-testid="app-contribution-list">
          {[...sidebarContribs, ...composerContribs].map((contrib) => (
            <ContributionRow key={contrib.id} contribution={contrib} />
          ))}
        </ul>
      </section>

      <section className="panel-section">
        <h4>{localize("mcp.pluginPanel.eventBusHeading", "Event Bus ({0})", recentEvents.length)}</h4>
        <p className="panel-section__hint">
          {localize("mcp.pluginPanel.eventBusHint", "Real-time plugin events sourced from the agent:event-log persistent log.")}
        </p>
        <ul className="event-log">
          {recentEvents.map((entry) => (
            <li key={`${entry.sequence}-${entry.type}`}>
              <span className="event-log__type">{entry.type}</span>
              <span className="event-log__time">#{entry.sequence} {formatTimestamp(entry.timestamp)}{eventSummary(entry) ? ` · ${eventSummary(entry)}` : ""}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

interface PluginRowProps {
  plugin: AppPluginStatus;
  onToggle: (id: string, enabled: boolean) => void;
  onReload: (id: string) => void;
  onReset: (id: string) => void;

  onConfigSave: (id: string, config: unknown) => Promise<string | undefined>;
  saved: { disabled?: boolean; config?: unknown; updatedAt: string } | null;
}

function PluginRow({
  plugin,
  onToggle,
  onReload,
  onReset,
  onConfigSave,
  saved,
}: PluginRowProps) {
  const isEnabled = plugin.state !== "disabled";
  const canReload = plugin.state === "loaded" || plugin.state === "failed";
  const [configText, setConfigText] = useState(() => JSON.stringify(saved?.config ?? {}, null, 2));
  const [configError, setConfigError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const savedConfigText = JSON.stringify(saved?.config ?? {}, null, 2);

  useEffect(() => {
    setConfigText(savedConfigText);
  }, [savedConfigText]);

  const handleConfigSubmit = async () => {
    let config: unknown;
    try {
      config = JSON.parse(configText);
    } catch (error) {
      setConfigError(localize("mcp.pluginPanel.invalidJson", "Invalid JSON: {0}", error instanceof Error ? error.message : String(error)));
      return;
    }
    setConfigError(null);
    setSavingConfig(true);
    try {
      const errorMessage = await onConfigSave(plugin.id, config);
      if (errorMessage) setConfigError(errorMessage);
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <li className="plugin-list__row" data-state={plugin.state} data-testid={`plugin-row-${plugin.id}`}>
      <span className="plugin-list__dot" style={{ backgroundColor: STATUS_COLORS[plugin.state] }} />
      <span className="plugin-list__id">{plugin.id}</span>
      <span className="plugin-list__name">{plugin.name}</span>
      {plugin.kind ? <span className="plugin-list__kind">{plugin.kind === "pi" ? "Pi" : "Cordis"}</span> : null}
      {plugin.mode === "adapter" ? (
        <span
          className="plugin-list__kind plugin-list__kind--adapter"
          title={plugin.commands && plugin.commands.length > 0
            ? localize("mcp.pluginPanel.adapterWithCommands", "Provided by {0}, projected slash commands: {1}", plugin.adapter ?? product.nameShort, plugin.commands.join(", "))
            : localize("mcp.pluginPanel.adapter", "Provided by {0}", plugin.adapter ?? product.nameShort)}
        >
          Adapter{plugin.commands && plugin.commands.length > 0 ? ` (${plugin.commands.length})` : ""}
        </span>
      ) : null}
      {plugin.mode === "adapter" && plugin.commands && plugin.commands.length > 0 ? (
        <span className="plugin-list__commands" data-testid={`plugin-commands-${plugin.id}`}>
          {plugin.commands.join(", ")}
        </span>
      ) : null}
      {plugin.kind === "pi" && plugin.sourceScope ? (
        <span
          className="plugin-list__kind plugin-list__kind--source"
          data-testid={`plugin-source-${plugin.id}`}
          title={plugin.sourceBaseDir ? `Source Directory: ${plugin.sourceBaseDir}` : undefined}
        >
          {plugin.sourceScope === "user" ? "User" : plugin.sourceScope === "project" ? "Project" : "Ephemeral"}
          {plugin.sourceOrigin === "package" ? "·Package" : "·Path"}
        </span>
      ) : null}
      <span className="plugin-list__state">{plugin.state}</span>
      {plugin.error ? <span className="plugin-list__error">{plugin.error}</span> : null}
      {saved ? (
        <span className="plugin-list__saved" data-testid={`plugin-saved-${plugin.id}`} title={`updated ${saved.updatedAt}`}>
          {localize("mcp.pluginPanel.savedLabel", "Saved")}
        </span>
      ) : null}
      <label className="plugin-list__toggle">
        <input
          type="checkbox"
          checked={isEnabled}
          disabled={plugin.managed === false}
          onChange={(event) => onToggle(plugin.id, event.target.checked)}
          aria-label={localize("mcp.pluginPanel.enableAria", "Enable {0}", plugin.id)}
        />
        <span>{isEnabled ? localize("mcp.pluginPanel.enabled", "Enabled") : localize("mcp.pluginPanel.disabled", "Disabled")}</span>
      </label>
      <button
        type="button"
        className="plugin-list__reload"
        onClick={() => onReload(plugin.id)}
        disabled={!canReload}
        aria-label={localize("mcp.pluginPanel.reloadAria", "Reload {0}", plugin.id)}
      >
        {localize("mcp.pluginPanel.reload", "Reload")}
      </button>
      <button
        type="button"
        className="plugin-list__reset"
        onClick={() => onReset(plugin.id)}
        disabled={!saved}
        aria-label={localize("mcp.pluginPanel.clearOverrideAria", "Clear persisted override for {0}", plugin.id)}
        title={saved ? `updated ${saved.updatedAt}` : localize("mcp.pluginPanel.noSavedOverride", "No saved override")}
      >
        {localize("mcp.pluginPanel.clearOverride", "Clear Override")}
      </button>
      {plugin.kind === "pi" && plugin.managed !== false ? (
        <div className="plugin-list__config">
          <label htmlFor={`plugin-config-${plugin.id}`}>Configuration JSON</label>
          <textarea
            id={`plugin-config-${plugin.id}`}
            aria-label={localize("mcp.pluginPanel.configureAria", "Configure {0}", plugin.id)}
            data-testid={`plugin-config-${plugin.id}`}
            value={configText}
            onChange={(event) => setConfigText(event.target.value)}
            rows={4}
            spellCheck={false}
            disabled={savingConfig}
          />
          {configError ? <span className="plugin-list__error">{configError}</span> : null}
          <button
            type="button"
            className="plugin-list__reload"
            onClick={() => void handleConfigSubmit()}
            disabled={savingConfig}
            aria-label={localize("mcp.pluginPanel.saveConfigAria", "Save configuration for {0}", plugin.id)}
          >
            {savingConfig ? localize("mcp.pluginPanel.savingConfig", "Saving...") : localize("mcp.pluginPanel.saveConfig", "Save Configuration")}
          </button>
        </div>
      ) : null}
    </li>
  );
}

interface ContributionRowProps {
  contribution: RendererContribution;
}

function ContributionRow({ contribution }: ContributionRowProps) {
  const payload = contribution.payload as { label?: string; description?: string };
  return (
    <li className="contribution-list__row" data-kind={contribution.kind}>
      <span className="contribution-list__kind">{contribution.kind}</span>
      <span className="contribution-list__id">{contribution.id}</span>
      {payload.label ? <span className="contribution-list__label">{payload.label}</span> : null}
      {payload.description ? (
        <span className="contribution-list__desc">{payload.description}</span>
      ) : null}
    </li>
  );
}
