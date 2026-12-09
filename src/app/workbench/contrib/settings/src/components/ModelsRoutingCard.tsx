/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Select } from "@app/ui-primitives";
import { product } from "@app/product";
import {
  agentsDefaultsGet,
  agentsDefaultsSave,
  onDefaultsChanged,
  type ModelOptionRow,
} from "@app/ui-contract/pi-client";
import type {
  AgentDefaults,
  AutoModeStrategy,
  PromptCachingMode,
  ThinkingLevelName,
} from "@app/shared-types";
import { setToast } from "@app/ui-state/toast-store";

interface ModelsRoutingCardProps {
  enabledModels: ModelOptionRow[];
  onDefaultsUpdated?: () => void;
}

export function ModelsRoutingCard({ enabledModels, onDefaultsUpdated }: ModelsRoutingCardProps) {
  const [defaults, setDefaults] = useState<AgentDefaults>({
    defaultModel: "",
    exploreSubagentModel: "",
    workerSubagentModel: "",
    browserSubagentModel: "",
    fastModel: "",
    defaultThinkingLevel: "medium",
    autoModeEnabled: false,
    autoModeStrategy: "balanced",
    fallbackModels: [],
    promptCachingMode: "auto",
    dailyBudgetUsd: 0,
    monthlyBudgetUsd: 0,
    budgetAutoDowngrade: false,
    defaultPermission: "default",
    rememberToolApprovals: true,
  });

  useEffect(() => {
    let active = true;
    void agentsDefaultsGet()
      .then((res) => {
        if (active) setDefaults((prev) => ({ ...prev, ...res }));
      })
      .catch(() => undefined);
    let unlisten: (() => void) | undefined;
    void onDefaultsChanged((next) => {
      if (active) setDefaults((prev) => ({ ...prev, ...next }));
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const savePatch = (patch: Partial<AgentDefaults>) => {
    const next = { ...defaults, ...patch };
    setDefaults(next);
    if (patch.defaultThinkingLevel) {
      try {
        window.localStorage.setItem("app.thinkingLevel", patch.defaultThinkingLevel);
      } catch {}
    }
    void agentsDefaultsSave(next)
      .then(() => onDefaultsUpdated?.())
      .catch((err) => {
        setToast(err instanceof Error ? err.message : "Failed to save model routing");
      });
  };

  return (
    <>
      <h3 className="settings-group-heading">Task Models</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Explore Subagent Model</div>
            <div className="settings-group__desc">
              Choose a dedicated model for fast codebase exploration or use the cost- and availability-aware default
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Explore Subagent Model"
              className="settings-select"
              data-testid="explore-subagent-model-select"
              value={defaults.exploreSubagentModel || "__default__"}
              onValueChange={(val) => savePatch({ exploreSubagentModel: val === "__default__" ? "" : val })}
            >
              <option value="__default__">Default</option>
              {enabledModels.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Worker & Swarm Model</div>
            <div className="settings-group__desc">
              Model used by parallel subagents, team members, and background tasks
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Worker Subagent Model"
              className="settings-select"
              value={defaults.workerSubagentModel || "__default__"}
              onValueChange={(val) => savePatch({ workerSubagentModel: val === "__default__" ? "" : val })}
            >
              <option value="__default__">Default</option>
              {enabledModels.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Browser Subagent Model</div>
            <div className="settings-group__desc">
              Vision/action model used by the built-in browser agent
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Browser Subagent Model"
              className="settings-select"
              value={defaults.browserSubagentModel || "__default__"}
              onValueChange={(val) => savePatch({ browserSubagentModel: val === "__default__" ? "" : val })}
            >
              <option value="__default__">Default</option>
              {enabledModels.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Default Conversation Model</div>
            <div className="settings-group__desc">
              Initial coordinator model used when opening a new chat session
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Default Conversation Model"
              className="settings-select"
              value={defaults.defaultModel || "__default__"}
              onValueChange={(val) => savePatch({ defaultModel: val === "__default__" ? "" : val })}
            >
              <option value="__default__">{`${product.nameShort} Auto Default`}</option>
              {enabledModels.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">Projects</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Coordinator effort</div>
            <div className="settings-group__desc">
              A new Project&apos;s coordinator starts at this effort. Synchronized live with the chat&apos;s model picker.
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Coordinator effort"
              className="settings-select"
              data-testid="coordinator-effort-select"
              value={defaults.defaultThinkingLevel || "medium"}
              onValueChange={(val) => savePatch({ defaultThinkingLevel: val as ThinkingLevelName })}
            >
              <option value="off">Off</option>
              <option value="minimal">Minimal</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="xhigh">Maximum (xhigh)</option>
            </Select>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">Smart Auto Routing & Cost Control</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Smart Auto Model Routing</div>
            <div className="settings-group__desc">
              Automatically pick the optimal configured model by task complexity when no manual model is pinned
            </div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(defaults.autoModeEnabled)}
              aria-label="Smart Auto Model Routing"
              className={"settings-switch" + (defaults.autoModeEnabled ? " settings-switch--on" : "")}
              onClick={() => savePatch({ autoModeEnabled: !defaults.autoModeEnabled })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Auto Strategy</div>
            <div className="settings-group__desc">Preference profile when selecting among enabled models</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Auto Strategy"
              className="settings-select"
              value={defaults.autoModeStrategy || "balanced"}
              onValueChange={(val) => savePatch({ autoModeStrategy: val as AutoModeStrategy })}
            >
              <option value="balanced">Balanced</option>
              <option value="quality">Max Quality</option>
              <option value="speed">Lowest Latency</option>
              <option value="cost">Lowest Cost</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Prompt Caching Policy</div>
            <div className="settings-group__desc">Control Anthropic/OpenAI prompt cache retention headers to cut repeat token costs</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Prompt Caching Policy"
              className="settings-select"
              value={defaults.promptCachingMode || "auto"}
              onValueChange={(val) => savePatch({ promptCachingMode: val as PromptCachingMode })}
            >
              <option value="auto">Auto</option>
              <option value="aggressive">Aggressive</option>
              <option value="off">Off</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Monthly Spend Guard (USD)</div>
            <div className="settings-group__desc">Optional spend ceiling before auto-downgrading expensive calls (0 = unlimited)</div>
          </div>
          <div className="settings-group__control">
            <input
              type="number"
              min={0}
              step={5}
              aria-label="Monthly Spend Guard USD"
              className="settings-input"
              value={defaults.monthlyBudgetUsd ?? 0}
              onChange={(e) => savePatch({ monthlyBudgetUsd: Math.max(0, Number(e.target.value) || 0) })}
            />
          </div>
        </div>
      </div>
    </>
  );
}
