/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Select,
} from "@app/ui-primitives";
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
} from "@app/ui-contract/pi-client";
import type { AgentDefaults } from "@app/shared-types";
import { setToast } from "@app/ui-state/toast-store";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";
import type { AgentsSubTab } from "../controller/settingsNav";
import { AgentsConversationCard } from "./AgentsConversationCard";
import { AgentsOutputStyleCard } from "./AgentsOutputStyleCard";
import { AgentsStatusLineCard } from "./AgentsStatusLineCard";
import { AgentsCheckpointsCard } from "./AgentsCheckpointsCard";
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
  const [showRuntimeDrawer, setShowRuntimeDrawer] = useState(initialSubTab !== "capabilities");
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
    if (initialSubTab !== "capabilities") setShowRuntimeDrawer(true);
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

  return (
    <div className="settings-section" data-testid="settings-page-agents">
      <h2 className="settings-section__title">{localize("settings.agents.heading", "Agents")}</h2>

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

      <AgentsEditingAdvancedCard config={config} onUpdateConfig={handleUpdateConfig} />

      <AgentsCheckpointsCard config={config} onUpdateConfig={handleUpdateConfig} />

      <AgentsWorktreesCard config={config} onUpdateConfig={handleUpdateConfig} />

      <h3 className="settings-group-heading">Runtime Governance</h3>
      <div className="settings-group">
        <Accordion
          type="single"
          collapsible
          value={showRuntimeDrawer ? "runtime" : ""}
          onValueChange={(v) => setShowRuntimeDrawer(v === "runtime")}
        >
          <AccordionItem value="runtime">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Subagents, Permissions, Audit & Diagnostics</div>
                <div className="settings-group__desc">
                  Inspect built-in subagents, workspace policy rules, audit logs, and runtime diagnostics
                </div>
              </div>
              <div className="settings-group__control">
                <AccordionTrigger
                  className="settings-btn"
                  data-testid="agent-runtime-drawer-toggle"
                >
                  {showRuntimeDrawer ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </AccordionTrigger>
              </div>
            </div>
            <AccordionContent className="settings-enterprise-body">
              <AgentsRuntimeDetails activeTab={subTab} />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>
    </div>
  );
}
