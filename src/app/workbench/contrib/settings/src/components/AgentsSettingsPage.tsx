/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { localize } from "@app/nls";
import {
  agentRuntimeConfigUpdate,
  agentsDefaultsGet,
  agentsDefaultsSave,
  flattenModels,
  providersList,
  useAgentRuntimeConfig,
  type AgentRuntimeConfigPatch,
} from "@app/ui-contract/pi-client";
import type { AgentDefaults } from "@app/shared-types";
import { setToast } from "@app/ui-state/toast-store";
import type { AgentsSubTab } from "../controller/settingsNav";
import { AgentsConversationCard } from "./AgentsConversationCard";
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

  useEffect(() => {
    setSubTab(initialSubTab);
    if (initialSubTab !== "capabilities") setShowRuntimeDrawer(true);
  }, [initialSubTab]);

  useEffect(() => {
    void agentsDefaultsGet()
      .then(setDefaults)
      .catch(() => undefined);
    void providersList()
      .then((res) => {
        const flat = flattenModels(res);
        setAvailableModels(flat.map((m) => ({ id: m.id, label: m.label || m.id })));
      })
      .catch(() => undefined);
  }, []);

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

  return (
    <div className="settings-section" data-testid="settings-page-agents">
      <h2 className="settings-section__title">{localize("settings.agents.heading", "Agents")}</h2>

      <AgentsConversationCard
        config={config}
        defaultModel={defaults.defaultModel}
        availableModels={availableModels}
        onUpdateConfig={handleUpdateConfig}
        onDefaultModelChange={handleDefaultModelChange}
      />

      <AgentsToolsExecutionCard config={config} onUpdateConfig={handleUpdateConfig} />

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
            <button
              type="button"
              className="settings-btn"
              aria-expanded={showRuntimeDrawer}
              data-testid="agent-runtime-drawer-toggle"
              onClick={() => setShowRuntimeDrawer((v) => !v)}
            >
              {showRuntimeDrawer ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          </div>
        </div>
        {showRuntimeDrawer && (
          <div className="settings-enterprise-body">
            <AgentsRuntimeDetails activeTab={subTab} />
          </div>
        )}
      </div>
    </div>
  );
}
