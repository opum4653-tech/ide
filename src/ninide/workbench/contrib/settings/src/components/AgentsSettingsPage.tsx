/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { localize } from "@ninide/nls";
import {
  agentRuntimeConfigUpdate,
  agentsDefaultsGet,
  agentsDefaultsSave,
  flattenModels,
  providersList,
  useAgentRuntimeConfig,
  type AgentRuntimeConfigPatch,
} from "@ninide/ui-contract/pi-client";
import type { AgentDefaults } from "@ninide/shared-types";
import { setToast } from "@ninide/ui-state/toast-store";
import type { AgentsSubTab } from "../controller/settingsNav";
import { AgentsConversationCard } from "./AgentsConversationCard";
import { AgentsToolsExecutionCard } from "./AgentsToolsExecutionCard";
import { AgentsEditingAdvancedCard } from "./AgentsEditingAdvancedCard";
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
    <div className="settings-page-section" data-testid="settings-page-agents">
      <h1 className="settings-page-heading">{localize("settings.agents.heading", "Agents")}</h1>

      <AgentsConversationCard
        config={config}
        defaultModel={defaults.defaultModel}
        availableModels={availableModels}
        onUpdateConfig={handleUpdateConfig}
        onDefaultModelChange={handleDefaultModelChange}
      />

      <AgentsToolsExecutionCard config={config} onUpdateConfig={handleUpdateConfig} />

      <AgentsEditingAdvancedCard config={config} onUpdateConfig={handleUpdateConfig} />

      <div className="settings-group__section-label">Runtime Governance</div>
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
