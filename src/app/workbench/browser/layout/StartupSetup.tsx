/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ArrowUpRight, Bot, Cpu, Layers, Palette } from "lucide-react";
import {
  agentRuntimeConfigGet,
  agentRuntimeConfigUpdate,
  agentsDefaultsGet,
  agentsDefaultsSave,
  flattenModels,
  onDefaultsChanged,
  permissionModeGet,
  permissionModeSet,
  providersList,
  useAgentRuntimeConfig,
  type AgentRunMode,
  type PermissionMode,
} from "@app/contract/ninsorAgentClient";
import { LanguagePicker } from "@app/locale/client";
import { localize } from "@app/nls";
import { Button, Select, Skeleton, Switch } from "@app/primitives";
import type { AgentDefaults } from "@app/sharedTypes";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import { setToast } from "@app/state/toastStore";
import { ThemePicker } from "@app/theme/client";
import type { AppShellRuntime, SettingsSection } from "../app/types";
import { applySplitPanePreset, detectSplitPanePreset, type SplitPaneLayoutPreset } from "./onboardingState";
import { useSplitPaneStore } from "./splitPaneController";
import { StartupBrandHeader } from "./StartupBrandHeader";
import styles from "./startupOnboarding.module.css";

export interface StartupSetupProps {
  runtime: Pick<AppShellRuntime, "init" | "initError">;
  onOpenSettingsSection(section: SettingsSection): void;
  onComplete(): void;
}

const DEFAULT_AGENT_DEFAULTS: AgentDefaults = {
  defaultModel: "",
  defaultThinkingLevel: "medium",
  autoModeEnabled: false,
  autoModeStrategy: "balanced",
  defaultPermission: "agent",
};

const MODE_OPTIONS = [
  { value: "agent", label: "Agent" },
  { value: "plan", label: "Plan" },
  { value: "debug", label: "Debug" },
  { value: "ask", label: "Ask" },
] as const;

const SAFETY_OPTIONS = [
  { value: "auto_review", label: "Auto Review" },
  { value: "ask", label: "Always Ask" },
  { value: "full_access", label: "Full Access" },
] as const;

const LAYOUT_OPTIONS = [
  { value: "single", label: "1 Agent Pane" },
  { value: "dual", label: "2 Split Panes" },
  { value: "quad", label: "2×2 Grid" },
] as const;

export function StartupSetup({
  runtime,
  onOpenSettingsSection,
  onComplete,
}: StartupSetupProps) {
  const config = useAgentRuntimeConfig();
  const splitRoot = useSplitPaneStore((s) => s.root);
  const splitPreset = detectSplitPanePreset(splitRoot);
  const livePermission = useLiveStatusStore((s) => s.permissionMode);

  const [hydrating, setHydrating] = useState(true);
  const [defaults, setDefaults] = useState<AgentDefaults>(DEFAULT_AGENT_DEFAULTS);
  const [modelCount, setModelCount] = useState(0);
  const [mode, setMode] = useState<PermissionMode>(() =>
    livePermission === "plan" || livePermission === "debug" || livePermission === "ask"
      ? livePermission
      : "agent",
  );

  useEffect(() => {
    let active = true;
    void Promise.all([
      agentRuntimeConfigGet().catch(() => undefined),
      agentsDefaultsGet().catch(() => null),
      providersList().then(flattenModels).catch(() => []),
      permissionModeGet().catch(() => "agent" as PermissionMode),
    ]).then(([, nextDefaults, enabledModels, nextMode]) => {
      if (!active) return;
      if (nextDefaults) setDefaults((prev) => ({ ...prev, ...nextDefaults }));
      setModelCount(Array.isArray(enabledModels) ? enabledModels.length : 0);
      if (nextMode) {
        setMode(nextMode);
        useLiveStatusStore.getState().setPermissionMode(nextMode);
      }
      setHydrating(false);
    });

    let unlisten: (() => void) | undefined;
    void onDefaultsChanged((next) => {
      if (active) setDefaults((prev) => ({ ...prev, ...next }));
    })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => undefined);

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const updateRuntime = (patch: Parameters<typeof agentRuntimeConfigUpdate>[0]) => {
    void agentRuntimeConfigUpdate(patch).catch((err) => {
      setToast(err instanceof Error ? err.message : "Failed to save configuration");
    });
  };

  const updateDefaults = (patch: Partial<AgentDefaults>) => {
    const next = { ...defaults, ...patch };
    setDefaults(next);
    void agentsDefaultsSave(next).catch((err) => {
      setToast(err instanceof Error ? err.message : "Failed to save defaults");
    });
  };

  const handleModeChange = (nextMode: PermissionMode) => {
    const prevMode = mode;
    setMode(nextMode);
    useLiveStatusStore.getState().setPermissionMode(nextMode);
    void permissionModeSet(nextMode).catch((err) => {
      setMode(prevMode);
      useLiveStatusStore.getState().setPermissionMode(prevMode);
      setToast(err instanceof Error ? err.message : "Failed to update mode");
    });
  };

  const sdkStatusKind = runtime.initError ? "error" : runtime.init ? "ready" : "starting";
  const sdkStatusText = runtime.initError
    ? localize("startup.onboarding.sdkUnavailable", "SDK Unavailable")
    : runtime.init
      ? localize("startup.onboarding.sdkReady", "Agent SDK Ready")
      : localize("startup.onboarding.sdkStarting", "Agent SDK Starting");

  return (
    <main className={`startup-welcome ${styles.setup}`} data-testid="startup-onboarding-setup">
      <div className={`startup-welcome__inner ${styles.setupInner}`}>
        <div className={`wb-spring-in ${styles.setupStageBody}`}>
          <StartupBrandHeader centered />

          {hydrating ? (
            <>
              <div className={styles.cardsGrid} role="status" aria-label="Loading setup controls" aria-busy="true">
                {Array.from({ length: 4 }, (_, index) => (
                  <div key={index} className={`settings-group ${styles.cardSkeleton}`} aria-hidden="true">
                    <Skeleton width="56%" height={16} borderRadius={6} />
                    <Skeleton width="92%" height={12} borderRadius={4} />
                    <Skeleton width="100%" height={34} borderRadius={6} />
                    <Skeleton width="100%" height={34} borderRadius={6} />
                  </div>
                ))}
              </div>
              <div className={styles.ctaSkeletonWrap} aria-hidden="true">
                <Skeleton width="100%" height={36} borderRadius={6} />
              </div>
            </>
          ) : (
            <>
              <div className={styles.cardsGrid} data-testid="startup-setup-cards">
                <section className={`settings-group ${styles.setupCard}`} data-testid="startup-card-appearance">
                  <div className={`settings-group__row ${styles.setupCardHeadRow}`}>
                    <div className="settings-group__info">
                      <h2 className={`settings-group__title ${styles.setupCardTitle}`}>
                        <Palette size={15} strokeWidth={1.75} className={styles.setupCardIcon} aria-hidden="true" />
                        <span>{localize("startup.card.appearance.title", "Appearance")}</span>
                      </h2>
                      <p className={`settings-group__desc ${styles.setupCardDesc}`}>
                        {localize("startup.card.appearance.desc", "Choose theme appearance and interface language.")}
                      </p>
                    </div>
                  </div>
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <span className="settings-group__title">{localize("startup.card.appearance.theme", "Theme")}</span>
                    </div>
                    <div className="settings-group__control">
                      <ThemePicker compact label={localize("startup.onboarding.appearance", "Appearance")} />
                    </div>
                  </div>
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <span className="settings-group__title">{localize("startup.card.appearance.language", "Language")}</span>
                    </div>
                    <div className="settings-group__control">
                      <LanguagePicker />
                    </div>
                  </div>
                </section>

                <section className={`settings-group ${styles.setupCard}`} data-testid="startup-card-brain">
                  <div className={`settings-group__row ${styles.setupCardHeadRow}`}>
                    <div className="settings-group__info">
                      <h2 className={`settings-group__title ${styles.setupCardTitle}`}>
                        <Bot size={15} strokeWidth={1.75} className={styles.setupCardIcon} aria-hidden="true" />
                        <span>{localize("startup.card.brain.title", "Autonomous Brain")}</span>
                      </h2>
                      <p className={`settings-group__desc ${styles.setupCardDesc}`}>
                        {localize("startup.card.brain.desc", "Set default conversation mode and tool safety policy.")}
                      </p>
                    </div>
                  </div>
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <span className="settings-group__title">{localize("startup.card.brain.mode", "Mode")}</span>
                    </div>
                    <div className="settings-group__control">
                      <Select
                        aria-label="Default Conversation Mode"
                        data-testid="setup-mode-select"
                        className="settings-select"
                        value={mode}
                        onValueChange={(val) => handleModeChange(val as PermissionMode)}
                        options={[...MODE_OPTIONS]}
                      />
                    </div>
                  </div>
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <span className="settings-group__title">{localize("startup.card.brain.safety", "Safety")}</span>
                    </div>
                    <div className="settings-group__control">
                      <Select
                        aria-label="Agent Safety Policy"
                        data-testid="setup-safety-select"
                        className="settings-select"
                        value={config.runMode}
                        onValueChange={(val) => updateRuntime({ runMode: val as AgentRunMode })}
                        options={[...SAFETY_OPTIONS]}
                      />
                    </div>
                  </div>
                </section>

                <section className={`settings-group ${styles.setupCard}`} data-testid="startup-card-models">
                  <div className={`settings-group__row ${styles.setupCardHeadRow}`}>
                    <div className="settings-group__info">
                      <h2 className={`settings-group__title ${styles.setupCardTitle}`}>
                        <Cpu size={15} strokeWidth={1.75} className={styles.setupCardIcon} aria-hidden="true" />
                        <span>{localize("startup.card.models.title", "Models & SDK")}</span>
                      </h2>
                      <p className={`settings-group__desc ${styles.setupCardDesc}`}>
                        {localize("startup.card.models.desc", "Manage model keys, SDK status, and Smart Auto routing.")}
                      </p>
                    </div>
                  </div>
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <span className="settings-group__title">
                        {modelCount > 0
                          ? localize("startup.onboarding.modelsConfigured", "{0} Active Models", modelCount)
                          : localize("startup.card.models.keysTitle", "Model Keys")}
                      </span>
                      <span
                        className={`settings-group__desc ${styles.sdkStatusDesc}`}
                        data-status={sdkStatusKind}
                        data-testid="startup-sdk-status"
                      >
                        <span className={styles.statusDot} aria-hidden="true" />
                        <span>{sdkStatusText}</span>
                      </span>
                    </div>
                    <div className="settings-group__control">
                      <Button
                        size="sm"
                        variant="secondary"
                        trailingIcon={<ArrowUpRight size={12} />}
                        onClick={() => onOpenSettingsSection("model")}
                        data-testid="setup-open-models"
                      >
                        {localize("startup.card.models.configure", "Configure")}
                      </Button>
                    </div>
                  </div>
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <span className="settings-group__title">{localize("startup.card.models.smartAuto", "Smart Auto")}</span>
                    </div>
                    <div className="settings-group__control">
                      <Switch
                        aria-label="Smart Auto Model Routing"
                        data-testid="setup-auto-routing-switch"
                        checked={Boolean(defaults.autoModeEnabled)}
                        onCheckedChange={(checked) => updateDefaults({ autoModeEnabled: checked })}
                      />
                    </div>
                  </div>
                </section>

                <section className={`settings-group ${styles.setupCard}`} data-testid="startup-card-workspace">
                  <div className={`settings-group__row ${styles.setupCardHeadRow}`}>
                    <div className="settings-group__info">
                      <h2 className={`settings-group__title ${styles.setupCardTitle}`}>
                        <Layers size={15} strokeWidth={1.75} className={styles.setupCardIcon} aria-hidden="true" />
                        <span>{localize("startup.card.workspace.title", "Workspace")}</span>
                      </h2>
                      <p className={`settings-group__desc ${styles.setupCardDesc}`}>
                        {localize("startup.card.workspace.desc", "Configure split agent panes and Tab inline completions.")}
                      </p>
                    </div>
                  </div>
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <span className="settings-group__title">{localize("startup.card.workspace.panes", "Split Panes")}</span>
                    </div>
                    <div className="settings-group__control">
                      <Select
                        aria-label="Multi-Agent Pane Layout"
                        data-testid="setup-layout-select"
                        className="settings-select"
                        value={splitPreset}
                        onValueChange={(val) => applySplitPanePreset(val as SplitPaneLayoutPreset)}
                        options={[...LAYOUT_OPTIONS]}
                      />
                    </div>
                  </div>
                  <div className="settings-group__row">
                    <div className="settings-group__info">
                      <span className="settings-group__title">{localize("startup.card.workspace.tabComplete", "Tab Complete")}</span>
                    </div>
                    <div className="settings-group__control">
                      <Switch
                        aria-label="Monaco Tab Inline Completions"
                        data-testid="setup-tab-switch"
                        checked={config.tabEnabled}
                        onCheckedChange={(checked) => updateRuntime({ tabEnabled: checked })}
                      />
                    </div>
                  </div>
                </section>
              </div>

              <Button
                size="md"
                variant="primary"
                className={styles.continueButton}
                onClick={onComplete}
                data-testid="startup-setup-continue"
              >
                {localize("startup.onboarding.continue", "Continue")}
              </Button>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
