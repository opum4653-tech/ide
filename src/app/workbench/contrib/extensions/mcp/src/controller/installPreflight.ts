/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  findNinsorPackageCatalogEntry,
  type MarketplacePluginEntry,
  type MarketplaceScanResult,
  type NinsorAgentPackageCatalogEntry,
} from "@app/sharedTypes";

export type PreflightLevel = "info" | "warning" | "danger";

export interface PreflightItem {
   
  id: string;
  level: PreflightLevel;
   
  label: string;
   
  detail: string;
}

export type PreflightAction = "install" | "upgrade" | "reinstall";

export interface InstallPreflight {
  pluginName: string;
   
  version: string | null;
   
  installedVersion: string | null;
  action: PreflightAction;
  sourceName: string;
  sourceKind: "local" | "remote" | "unknown";
  sourceLocation: string;
   
  facts: PreflightItem[];
   
  risks: PreflightItem[];
   
  blockers: PreflightItem[];
   
  takeover: { capability: string; capabilityLabel: string; owner: string } | null;
   
  requiresConfirmation: boolean;
}

function sourceKindOf(source: MarketplaceScanResult): "local" | "remote" | "unknown" {
  if (source.sourceKindValue === "local" || source.sourceKindValue === "remote") {
    return source.sourceKindValue;
  }
   
  const url = source.sourceUrlOrPath ?? "";
  if (/^(https?|git|ssh):\/\//i.test(url) || /^git@/.test(url)) return "remote";
  return url ? "local" : "unknown";
}

export function resolvePreflightAction(plugin: MarketplacePluginEntry): PreflightAction {
  const installed = plugin.installStatus === "installed";
  if (!installed) return "install";
  if (plugin.installedVersion && plugin.version && plugin.installedVersion !== plugin.version) return "upgrade";
  return "reinstall";
}

export function buildInstallPreflight(
  source: MarketplaceScanResult,
  plugin: MarketplacePluginEntry,
  options?: { catalogEntry?: NinsorAgentPackageCatalogEntry | null },
): InstallPreflight {
  const sourceKind = sourceKindOf(source);
  const action = resolvePreflightAction(plugin);
  const facts: PreflightItem[] = [];
  const risks: PreflightItem[] = [];
  const blockers: PreflightItem[] = [];

  if (!source.sourceUrlOrPath) {
    blockers.push({
      id: "missing-source",
      level: "danger",
      label: "Marketplace source has no location",
      detail: "This entry's source is missing sourceUrlOrPath; installation will be rejected by the main process. Fix the source configuration first.",
    });
  }
  if (!plugin.relativePath) {
    blockers.push({
      id: "missing-relative-path",
      level: "danger",
      label: "Entry missing package path",
      detail: "Cannot locate the package to install without relativePath (a subdirectory for local sources or a package path for remote sources).",
    });
  }

  facts.push({
    id: "source",
    level: "info",
    label: `Source: ${source.sourceName}${source.builtIn ? " (Built-in)" : ""}`,
    detail:
      sourceKind === "remote"
        ? `Remote directory ${source.sourceUrlOrPath}`
        : `Local directory ${source.sourceUrlOrPath}`,
  });
  if (plugin.version) {
    facts.push({
      id: "version",
      level: "info",
      label: `Target version v${plugin.version}`,
      detail: plugin.installedVersion
        ? `Currently installed v${plugin.installedVersion}`
        : "This package has not been installed yet",
    });
  }

  const payload: string[] = [];
  if (plugin.skillCount > 0) payload.push(`${plugin.skillCount} skills`);
  if (plugin.hasAgents) payload.push("agent definitions");
  if (plugin.hasMcp) payload.push("MCP servers");
  if (plugin.hasHooks) payload.push("hooks");
  facts.push({
    id: "payload",
    level: "info",
    label: payload.length > 0 ? `Includes: ${payload.join(" / ")}` : "No extra contents declared",
    detail: "Details come from the marketplace index; installation places these files in the agent plugins directory.",
  });

  if (plugin.hasHooks) {
    risks.push({
      id: "hooks-exec",
      level: "danger",
      label: "Contains hooks: scripts inside will execute after installation",
      detail:
        "Hooks run with your user privileges without sandboxing. Only install packages from trusted sources; you can uninstall anytime under Plugins · Marketplace -> Installed.",
    });
  }
  if (plugin.hasMcp) {
    risks.push({
      id: "mcp-external",
      level: "warning",
      label: "Contains MCP servers: allows models to invoke external services",
      detail: "MCP servers allow models to call local or remote tools. Review each server under Connectors after installation.",
    });
  }
  if (action !== "install") {
    risks.push({
      id: "overwrite-existing",
      level: "warning",
      label: action === "upgrade" ? "Upgrade will overwrite the currently installed version" : "Reinstall will overwrite the installed directory",
      detail: "Overwritten versions cannot roll back automatically unless you keep a backup of the previous package.",
    });
  }
  if (sourceKind === "remote" && !plugin.remoteRef) {
    risks.push({
      id: "remote-unpinned",
      level: "warning",
      label: "Remote source is not pinned to a version",
      detail: `Installs the current state from (${plugin.remoteUrl || source.sourceUrlOrPath}). Ask the source maintainer to declare remoteRef (tag / commit) for reproducible builds.`,
    });
  }
  if (sourceKind === "local") {
    risks.push({
      id: "local-untracked",
      level: "warning",
      label: "Local directory source: contents reflect disk state",
      detail: "Installation reads from this directory on disk; subsequent changes or deletions there are not tracked.",
    });
  }

  const catalog = options?.catalogEntry ?? findNinsorPackageCatalogEntry(plugin.name);
  const takeover = catalog && catalog.passthrough
    ? { capability: catalog.capability, capabilityLabel: catalog.capabilityLabel, owner: catalog.owner }
    : null;
  if (takeover) {
    risks.push({
      id: "capability-takeover",
      level: "warning",
      label: `Will take over "${takeover.capabilityLabel}" capability`,
      detail: `After installation, App prioritizes the native package implementation (capability: ${takeover.capability}, owner: ${takeover.owner}) while keeping built-in handling as fallback. Uninstalling restores default behavior.`,
    });
  }

  return {
    pluginName: plugin.name,
    version: plugin.version ?? null,
    installedVersion: plugin.installedVersion ?? null,
    action,
    sourceName: source.sourceName,
    sourceKind,
    sourceLocation: source.sourceUrlOrPath ?? "",
    facts,
    risks,
    blockers,
    takeover,
     
    requiresConfirmation: risks.length > 0 || action !== "install",
  };
}
