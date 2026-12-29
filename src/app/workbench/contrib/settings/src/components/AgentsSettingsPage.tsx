/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ArrowLeft, Search as SearchIcon } from "lucide-react";
import { Button, Select } from "@app/primitives";
import { localize } from "@app/nls";
import {
  agentRuntimeConfigUpdate,
  agentSlotList,
  agentSlotSelect,
  agentSlotSnapshot,
  agentsDefaultsGet,
  agentsDefaultsSave,
  flattenModels,
  providersList,
  useAgentRuntimeConfig,
  type AgentProviderDescriptor,
  type AgentRuntimeConfigPatch,
  type AgentSlotSnapshot,
} from "@app/contract/ninsorAgentClient";
import type { AgentDefaults } from "@app/sharedTypes";
import { setToast } from "@app/state/toastStore";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import type { AgentsSubTab } from "../controller/settingsNav";
import { AgentsConversationCard } from "./AgentsConversationCard";
import { AgentsOutputStyleCard } from "./AgentsOutputStyleCard";
import { AgentsStatusLineCard } from "./AgentsStatusLineCard";
import { AgentsCheckpointsCard } from "./AgentsCheckpointsCard";
import { AgentsComputerUseCard } from "./AgentsComputerUseCard";
import { AgentsToolsExecutionCard } from "./AgentsToolsExecutionCard";
import { AgentsEditingAdvancedCard } from "./AgentsEditingAdvancedCard";
import { AgentsWorktreesCard } from "./AgentsWorktreesCard";
import { AgentsRuntimeDetails } from "./AgentsRuntimeDetails";

export function AgentsSettingsPage({
  initialSubTab = "capabilities",
}: {
  initialSubTab?: AgentsSubTab;
} = {}) {
  const config = useAgentRuntimeConfig();
  const [subTab, setSubTab] = useState<AgentsSubTab>(initialSubTab);
  const [runtimeOpen, setRuntimeOpen] = useState(false);
  const [runtimeQuery, setRuntimeQuery] = useState("");
  const [defaults, setDefaults] = useState<AgentDefaults>({
    defaultModel: "",
    defaultPermission: "",
    rememberToolApprovals: undefined,
  });
  const [availableModels, setAvailableModels] = useState<Array<{ id: string; label: string }>>([]);
  const [slotSnapshot, setSlotSnapshot] = useState<AgentSlotSnapshot | null>(null);
  const [slotProviders, setSlotProviders] = useState<readonly AgentProviderDescriptor[]>([]);
  const slotsVersion = useLiveStatusStore((s) => s.slotsVersion);
  const defaultsVersion = useLiveStatusStore((s) => s.defaultsVersion);
  const providersVersion = useLiveStatusStore((s) => s.providersVersion);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (typeof agentSlotSnapshot === "function") {
      void agentSlotSnapshot()
        .then(setSlotSnapshot)
        .catch(() => undefined);
    }
    if (typeof agentSlotList === "function") {
      void agentSlotList()
        .then(setSlotProviders)
        .catch(() => undefined);
    }
    void agentsDefaultsGet()
      .then(setDefaults)
      .catch(() => undefined);
    void providersList()
      .then((res) => {
        const flat = flattenModels(res);
        setAvailableModels(flat.map((m) => ({ id: m.id, label: m.label || m.id })));
      })
      .catch(() => undefined);
  }, [slotsVersion, defaultsVersion, providersVersion]);

  const handleSelectAgentProvider = (value: string) => {
    if (typeof agentSlotSelect !== "function") return;
    const targetId = value === "__none__" ? null : value;
    void agentSlotSelect(targetId)
      .then((next) => {
        setSlotSnapshot(next);
        setToast(
          next.activeProviderId
            ? localize("settings.agents.slotSwitched", "Active agent set to {0}", next.activeDescriptor?.name ?? next.activeProviderId)
            : localize("settings.agents.slotDisabled", "Agent disabled — standalone editor mode active"),
        );
      })
      .catch((err) => {
        setToast(err instanceof Error ? err.message : "Failed to switch agent provider");
      });
  };

  const handleUpdateConfig = (patch: AgentRuntimeConfigPatch) => {
    void agentRuntimeConfigUpdate(patch).catch((err) => {
      setToast(err instanceof Error ? err.message : "Failed to update Agent settings");
    });
  };

  const handleDefaultModelChange = (defaultModel: string) => {
    const next: AgentDefaults = { ...defaults, defaultModel };
    setDefaults(next);
    void agentsDefaultsSave(next).catch((err) => {
      setToast(err instanceof Error ? err.message : "Failed to save default model");
    });
  };

  const activeSlotValue = slotSnapshot?.activeProviderId ?? (slotSnapshot?.status === "disabled" ? "__none__" : "builtin");
  const slotOptions = [
    ...(slotProviders.length > 0
      ? slotProviders.map((provider) => ({ value: provider.id, label: provider.name }))
      : [{ value: "builtin", label: localize("settings.agents.builtinName", "Built-in Coding Agent") }]),
    { value: "__none__", label: localize("settings.agents.slotNoneLabel", "Disabled (Standalone Editor / No Agent)") },
  ];

  if (runtimeOpen) {
    const runtimeTabOptions: Array<{ value: AgentsSubTab; label: string }> = [
      { value: "capabilities", label: localize("settings.agent.tabCapabilities", "Subagents & Capabilities") },
      { value: "plugins", label: localize("settings.agent.tabPlugins", "Plugins & Resources") },
      { value: "audit", label: localize("settings.agent.tabAudit", "Permissions & Audit") },
      { value: "diagnostics", label: localize("settings.agent.tabDiagnostics", "Diagnostics") },
    ];
    return (
      <div className="settings-section" data-testid="settings-page-agents-runtime">
        <div className="settings-actions">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leadingIcon={<ArrowLeft size={14} />}
            onClick={() => setRuntimeOpen(false)}
            data-testid="agents-runtime-back"
          >
            {localize("settings.agent.runtimeBack", "Back")}
          </Button>
        </div>
        <h2 className="settings-section__title">
          {localize("settings.agent.runtimeHeading", "Subagents, Permissions, Audit & Diagnostics")}
        </h2>
        <p className="settings-section__desc">
          {localize("settings.agent.runtimeDesc", "Inspect active subagents, permission rules, audit trails, and runtime diagnostics.")}
        </p>
        <div className="settings-search">
          <SearchIcon size={13} strokeWidth={1.75} className="settings-search__icon" aria-hidden="true" />
          <input
            type="text"
            className="settings-search__input"
            placeholder={localize("settings.agent.runtimeSearchPlaceholder", "Search subagents, permissions, audit, diagnostics...")}
            value={runtimeQuery}
            onChange={(event) => setRuntimeQuery(event.target.value)}
            aria-label={localize("settings.agent.runtimeSearchAria", "Search runtime details")}
            data-testid="agents-runtime-search-input"
          />
        </div>
        <div className="settings-group">
          <div className="settings-group__row">
            <div className="settings-group__info">
              <div className="settings-group__title">{localize("settings.agent.runtimeSection", "Section")}</div>
            </div>
            <div className="settings-group__control">
              <Select
                aria-label={localize("settings.agent.runtimeSectionAria", "Runtime details section")}
                data-testid="agents-runtime-section-select"
                className="settings-select"
                value={subTab}
                onValueChange={(value) => setSubTab(value as AgentsSubTab)}
                options={runtimeTabOptions}
              />
            </div>
          </div>
        </div>
        <AgentsRuntimeDetails activeTab={subTab} query={runtimeQuery} />
      </div>
    );
  }

  return (
    <div className="settings-section" data-testid="settings-page-agents">
      <h2 className="settings-section__title">{localize("settings.agents.heading", "Agents")}</h2>
      <p className="settings-section__desc">
        {localize("settings.agents.desc", "Configure autonomous agent runtimes, safety boundaries, allowlists, and context limits.")}
      </p>

      <h3 className="settings-group-heading">
        {localize("settings.agents.slotHeading", "Agent Runtime Slot")}
      </h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">
              {localize("settings.agents.slotTitle", "Active Agent Provider")}
            </div>
            <div className="settings-group__desc">
              {localize(
                "settings.agents.slotDesc",
                "Switch between the pre-bundled built-in agent, another registered runtime, or disable the agent while keeping the editor and tools active.",
              )}
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Active Agent Provider"
              data-testid="agent-slot-select"
              className="settings-select"
              value={activeSlotValue}
              onValueChange={handleSelectAgentProvider}
              options={slotOptions}
            />
          </div>
        </div>
      </div>

      <AgentsConversationCard
        config={config}
        defaultModel={defaults.defaultModel}
        availableModels={availableModels}
        onUpdateConfig={handleUpdateConfig}
        onDefaultModelChange={handleDefaultModelChange}
      />

      <AgentsOutputStyleCard />

      <AgentsStatusLineCard />

      <AgentsToolsExecutionCard config={config} onUpdateConfig={handleUpdateConfig} />

      <AgentsComputerUseCard config={config} onUpdateConfig={handleUpdateConfig} />

      <AgentsEditingAdvancedCard config={config} onUpdateConfig={handleUpdateConfig} />

      <AgentsCheckpointsCard config={config} onUpdateConfig={handleUpdateConfig} />

      <AgentsWorktreesCard config={config} onUpdateConfig={handleUpdateConfig} />

      <h3 className="settings-group-heading">Runtime Governance</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Subagents, Permissions, Audit & Diagnostics</div>
            <div className="settings-group__desc">
              Inspect built-in subagents, workspace policy rules, audit logs, and runtime diagnostics
            </div>
          </div>
          <div className="settings-group__control">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => {
                setRuntimeQuery("");
                setRuntimeOpen(true);
              }}
              data-testid="agent-runtime-open"
            >
              {localize("settings.agent.runtimeOpen", "Open")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
