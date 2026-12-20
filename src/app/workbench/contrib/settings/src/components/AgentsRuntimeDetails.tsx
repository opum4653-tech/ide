/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState, type ComponentType } from "react";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";
import { HardDrive, RefreshCw, Shield } from "lucide-react";
import { localize } from "@app/nls";
import { Button, Skeleton } from "@app/ui-primitives";
import { microkernelSnapshot, useSlotComponents, type MicrokernelSnapshot } from "@app/ui-runtime/client";
import { AppPluginPanel, PluginsPanel, ResourceCatalogPanel } from "@app/ui-mcp";
import { useAgentPaths } from "@app/ui-shared/use-agent-paths";
import {
  agentsList,
  commandsList,
  mcpList,
  permissionList,
  skillsList,
} from "@app/ui-contract/pi-client";
import type {
  AgentEntry,
  McpServerEntry,
  PermissionRule,
  SkillInfo,
  SlashCommand,
} from "@app/shared-types";
import type { AgentsSubTab } from "../controller/settingsNav";
import { AuditSettingsPanel } from "./AuditSettingsPanel";
import { DiagnosticsSettingsPanel } from "./DiagnosticsSettingsPanel";

function scopeLabel(scope: string): string {
  switch (scope) {
    case "user":
      return localize("settings.scope.user", "User");
    case "local":
      return localize("settings.scope.local", "Local");
    case "repo":
    case "project":
      return localize("settings.scope.project", "Project");
    case "server":
      return localize("settings.scope.server", "Server");
    case "bundled":
    case "builtin":
      return localize("settings.scope.builtin", "Built-in");
    case "plugin":
      return localize("settings.scope.plugin", "Plugin");
    default:
      return scope;
  }
}

export function AgentsRuntimeDetails({ activeTab }: { activeTab: AgentsSubTab }) {
  const agentPaths = useAgentPaths();
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [servers, setServers] = useState<McpServerEntry[]>([]);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [assistants, setAssistants] = useState<AgentEntry[]>([]);
  const [rules, setRules] = useState<PermissionRule[]>([]);
  const [microkernel, setMicrokernel] = useState<MicrokernelSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedSlots, setExpandedSlots] = useState(false);
  const mcpVersion = useLiveStatusStore((s) => s.mcpVersion);
  const pluginsVersion = useLiveStatusStore((s) => s.pluginsVersion);
  const commandsVersion = useLiveStatusStore((s) => s.commandsVersion);
  const agentsVersion = useLiveStatusStore((s) => s.agentsVersion);

  const pluginsSlot = useSlotComponents("placeholder.plugins")[0] as ComponentType<unknown> | undefined;
  const appPluginSlot = useSlotComponents("placeholder.app-plugin")[0] as ComponentType<unknown> | undefined;
  const resourcesSlot = useSlotComponents("placeholder.resource-catalog")[0] as ComponentType<unknown> | undefined;
  const PluginsImpl = pluginsSlot ?? PluginsPanel;
  const AppPluginImpl = appPluginSlot ?? AppPluginPanel;
  const ResourceCatalogImpl = resourcesSlot ?? ResourceCatalogPanel;

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [sk, mc, cmd, ag, rl] = await Promise.all([
        skillsList().catch(() => [] as SkillInfo[]),
        mcpList().catch(() => [] as McpServerEntry[]),
        commandsList().catch(() => [] as SlashCommand[]),
        agentsList().catch(() => [] as AgentEntry[]),
        permissionList().catch(() => [] as PermissionRule[]),
      ]);
      setSkills(sk);
      setServers(mc);
      setCommands(cmd);
      setAssistants(ag);
      setRules(rl);
      try {
        setMicrokernel(microkernelSnapshot());
      } catch {
        setMicrokernel(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, mcpVersion, pluginsVersion, commandsVersion, agentsVersion]);

  if (activeTab === "plugins") {
    return (
      <div className="settings-enterprise-stack">
        <PluginsImpl />
        <AppPluginImpl />
        <ResourceCatalogImpl />
      </div>
    );
  }

  if (activeTab === "audit") {
    return (
      <div className="settings-enterprise-stack">
        <div className="settings-inline-drawer">
          <div className="settings-row">
            <div className="settings-row__label">
              <Shield size={15} />
              <span>{localize("settings.security.configuredRules", "Configured Permission Rules")}</span>
            </div>
            <div className="settings-row__control">
              {loading ? <Skeleton width={60} height={13} /> : localize("settings.security.ruleCount", "{0} rules", rules.length)}
            </div>
          </div>
          {rules.length > 0 && (
            <ul className="rules-list">
              {rules.map((r, i) => (
                <li key={i} className={`rules-list__item rules-list__item--${r.action}`}>
                  <span className="rules-list__action">{r.action}</span>
                  <span className="rules-list__tool">{r.tool}</span>
                  {r.pattern && <span className="rules-list__pattern">{r.pattern}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <AuditSettingsPanel />
      </div>
    );
  }

  if (activeTab === "diagnostics") {
    const shownSlots = microkernel ? (expandedSlots ? microkernel.slots : microkernel.slots.slice(0, 8)) : [];
    return (
      <div className="settings-enterprise-stack">
        <DiagnosticsSettingsPanel />
        {microkernel && (
          <div className="settings-inline-drawer" data-testid="microkernel-summary">
            <div className="settings-row">
              <div className="settings-row__label">
                <HardDrive size={15} />
                <span>{localize("settings.microkernel.heading", "Microkernel Slot Registry")}</span>
              </div>
              <div className="settings-row__control">
                <code>{microkernel.snapshotRows}</code> slots ·{" "}
                <code>{microkernel.packages.length - microkernel.failedPackages}/{microkernel.packages.length}</code> packages
              </div>
            </div>
            <ul className="help-list" data-testid="microkernel-slots">
              {shownSlots.map((slot) => (
                <li key={slot.name} data-slot={slot.name} data-entries={slot.entries}>
                  <code>{slot.name}</code>
                  <span className="settings-hint"> · {slot.kind} · {slot.entries} entries</span>
                </li>
              ))}
            </ul>
            {microkernel.slots.length > shownSlots.length && (
              <div className="settings-actions">
                <Button size="sm" variant="secondary" onClick={() => setExpandedSlots(true)}>
                  {localize("settings.microkernel.expandAll", "Show all {0} slots", microkernel.snapshotRows)}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  const enabledSkills = skills.filter((s) => s.enabled);
  const enabledServers = servers.filter((s) => s.enabled);

  return (
    <div className="settings-enterprise-stack" data-testid="agents-capabilities-panel">
      <div className="settings-actions">
        <Button size="sm" variant="secondary" leadingIcon={<RefreshCw size={12} className={loading ? "spin" : undefined} />} onClick={() => void reload()} disabled={loading}>
          {loading ? localize("settings.agent.loading", "Loading...") : localize("settings.agent.refresh", "Refresh")}
        </Button>
      </div>

      {loading ? (
        <Skeleton count={4} height={22} />
      ) : (
        <>
          <div className="agent-stats">
            <div className="agent-stats__item">
              <div className="agent-stats__num">{enabledSkills.length}</div>
              <div className="agent-stats__label">{localize("settings.agent.enabledSkills", "Enabled Skills")}</div>
            </div>
            <div className="agent-stats__item">
              <div className="agent-stats__num">{enabledServers.length}</div>
              <div className="agent-stats__label">{localize("settings.agent.connectedMcp", "Connected MCP")}</div>
            </div>
            <div className="agent-stats__item">
              <div className="agent-stats__num">{commands.length}</div>
              <div className="agent-stats__label">{localize("settings.agent.slashCommandsLabel", "Slash Commands")}</div>
            </div>
            <div className="agent-stats__item">
              <div className="agent-stats__num">{assistants.length}</div>
              <div className="agent-stats__label">{localize("settings.agent.assistantsLabel", "Assistants")}</div>
            </div>
          </div>

          <details className="agent-section" open>
            <summary className="agent-section__title">
              {localize("settings.agent.skillsHeading", "Skills ({0})", skills.length)}
            </summary>
            <div className="agent-section__body">
              {skills.length === 0 ? (
                <p className="settings-hint">{localize("settings.agent.noSkillsHint", "No skills registered.")}</p>
              ) : (
                <ul className="agent-list">
                  {skills.map((s) => (
                    <li key={s.name + (s.path ?? "")} className={`agent-list__item ${s.enabled ? "" : "agent-list__item--muted"}`}>
                      <span className="agent-list__name">{s.displayName ?? s.name}</span>
                      {s.scope && <span className="agent-list__badge">{scopeLabel(s.scope)}</span>}
                      <span className={`agent-list__status ${s.enabled ? "agent-list__status--on" : "agent-list__status--off"}`}>
                        {s.enabled ? localize("settings.agent.enabled", "Enabled") : localize("settings.agent.disabled", "Disabled")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>

          <details className="agent-section">
            <summary className="agent-section__title">
              {localize("settings.agent.mcpConnectorsHeading", "MCP Connectors ({0})", servers.length)}
            </summary>
            <div className="agent-section__body">
              {servers.length === 0 ? (
                <p className="settings-hint">
                  {localize("settings.agent.noMcpPrefix", "No MCP connectors configured yet. Edit")} <code>{agentPaths.mcpConfig}</code>.
                </p>
              ) : (
                <ul className="agent-list">
                  {servers.map((s) => (
                    <li key={s.name} className={`agent-list__item ${s.enabled ? "" : "agent-list__item--muted"}`}>
                      <span className="agent-list__name">{s.name}</span>
                      {s.transport && <span className="agent-list__badge">{s.transport}</span>}
                      {s.source && <span className="agent-list__badge">{scopeLabel(s.source)}</span>}
                      <span className={`agent-list__status ${s.enabled ? "agent-list__status--on" : "agent-list__status--off"}`}>
                        {s.enabled ? localize("settings.agent.enabled", "Enabled") : localize("settings.agent.disabled", "Disabled")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>

          <details className="agent-section">
            <summary className="agent-section__title">
              {localize("settings.assistant.configuredCount", "Configured Assistants ({0})", assistants.length)}
            </summary>
            <div className="agent-section__body">
              {assistants.length === 0 ? (
                <p className="settings-hint">
                  {localize("settings.assistant.nonePrefix", "No custom assistants found under")} <code>{agentPaths.agents}/</code>.
                </p>
              ) : (
                <ul className="agent-list">
                  {assistants.map((a) => (
                    <li key={a.path} className="agent-list__item">
                      <span className="agent-list__name">{a.name}</span>
                      <span className="agent-list__badge">{a.scope === "user" ? "User" : "Project"}</span>
                      {a.description && <span className="agent-list__desc">{a.description}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </>
      )}
    </div>
  );
}
