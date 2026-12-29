/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Copy, Download, ExternalLink, RotateCcw } from "lucide-react";
import { localize } from "@app/nls";
import { Button, RefreshButton, Select, Switch } from "@app/primitives";
import { useLocale } from "@app/locale/client";
import { APP_BRAND_NAME, APP_VERSION } from "@app/platform/appVersion";
import {
  checkForUpdates,
  DisablementReason,
  downloadAvailableUpdate,
  getLastActiveUpdateMode,
  getUpdateSnapshotState,
  installDownloadedUpdate,
  setUpdateConfiguration,
  subscribeUpdateSnapshot,
  type IUpdateSnapshot,
  type UpdateMode,
} from "@app/platform/updateClient";
import { useAgentPaths } from "@app/shared/useAgentPaths";
import { setToast } from "@app/state/toastStore";

export function AboutSettingsPage({
  onReplayTour,
}: {
  onReplayTour?: () => void;
} = {}) {
  const { t } = useLocale();
  const agentPaths = useAgentPaths();
  const [updateState, setUpdateState] = useState<IUpdateSnapshot>(() => getUpdateSnapshotState());
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => subscribeUpdateSnapshot(setUpdateState), []);

  const config = updateState.config;
  const isManuallyDisabled =
    config.mode === "none" || config.disablementReason === DisablementReason.ManuallyDisabled;
  const isDisabled = updateState.status === "disabled";

  const updateLabel =
    isManuallyDisabled
      ? t("settings.update.disabled")
      : isDisabled && config.disablementReason === DisablementReason.MissingConfiguration
        ? t("settings.update.missingConfig")
        : updateState.status === "checking"
          ? t("settings.update.checking")
          : updateState.status === "available"
            ? t("settings.update.available", { version: updateState.version ?? "" })
            : updateState.status === "downloading"
              ? t("settings.update.downloading", { percent: Math.round(updateState.percent ?? 0) })
              : updateState.status === "downloaded"
                ? t("settings.update.downloaded")
                : updateState.status === "updating"
                  ? t("settings.update.updating")
                  : updateState.status === "ready"
                    ? t("settings.update.ready")
                    : updateState.status === "error"
                      ? t("settings.update.error", { error: updateState.error ?? "" })
                      : updateState.status === "not-available"
                        ? t("settings.update.upToDate")
                        : !config.configured
                          ? t("settings.update.missingConfig")
                          : t("settings.update.check");

  const handleModeChange = async (mode: UpdateMode) => {
    setSavingConfig(true);
    try {
      await setUpdateConfiguration({ mode });
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleAutoUpdate = async (enabled: boolean) => {
    const nextMode: UpdateMode = enabled ? getLastActiveUpdateMode() : "none";
    await handleModeChange(nextMode);
  };

  const handleToggleAutoDownload = async (enabled: boolean) => {
    setSavingConfig(true);
    try {
      await setUpdateConfiguration({ enableAutoDownload: enabled });
    } catch (err) {
      setToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCopyInfo = async () => {
    const text = [
      `${APP_BRAND_NAME} v${APP_VERSION}`,
      `Platform: ${typeof navigator !== "undefined" ? navigator.platform : "unknown"}`,
      `Agent Home: ${agentPaths.home}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setToast(localize("settings.about.copied", "Copied system details to clipboard."));
    } catch {
      setToast(text);
    }
  };

  return (
    <div className="settings-section" data-testid="settings-page-about">
      <h2 className="settings-section__title">{`About ${APP_BRAND_NAME}`}</h2>
      <p className="settings-section__desc">
        {localize("settings.about.desc", "View application version details, runtime paths, and automatic update controls.")}
      </p>

      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{APP_BRAND_NAME}</div>
            <div className="settings-group__desc">
              {localize("settings.about.versionLine", "Version {0} · Autonomous Agent Workbench", APP_VERSION)}
            </div>
          </div>
          <div className="settings-group__control">
            <Button size="sm" variant="secondary" leadingIcon={<Copy size={12} />} onClick={() => void handleCopyInfo()}>
              {localize("settings.about.copyInfo", "Copy Info")}
            </Button>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">{t("settings.update.heading")}</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{t("settings.update.autoEnabled")}</div>
            <div className="settings-group__desc">{t("settings.update.autoEnabledDesc")}</div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={!isManuallyDisabled}
              disabled={savingConfig}
              aria-label={t("settings.update.autoEnabled")}
              data-testid="about-auto-update-toggle"
              onCheckedChange={(checked) => void handleToggleAutoUpdate(checked)}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{t("settings.update.mode")}</div>
            <div className="settings-group__desc">{t("settings.update.modeDesc")}</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label={t("settings.update.mode")}
              className="settings-select"
              value={config.mode}
              disabled={savingConfig}
              data-testid="about-update-mode-select"
              onValueChange={(value) => void handleModeChange(value as UpdateMode)}
            >
              <option value="default">{t("settings.update.modeDefault")}</option>
              <option value="start">{t("settings.update.modeStart")}</option>
              <option value="manual">{t("settings.update.modeManual")}</option>
              <option value="none">{t("settings.update.modeNone")}</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{t("settings.update.autoDownload")}</div>
            <div className="settings-group__desc">{t("settings.update.autoDownloadDesc")}</div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={config.enableAutoDownload}
              disabled={savingConfig || isManuallyDisabled}
              aria-label={t("settings.update.autoDownload")}
              data-testid="about-auto-download-toggle"
              onCheckedChange={(checked) => void handleToggleAutoDownload(checked)}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{t("settings.update.title")}</div>
            <div className="settings-group__desc" data-testid="about-update-status-desc">{updateLabel}</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <RefreshButton
              size="sm"
              variant="secondary"
              iconSize={12}
              loading={updateState.status === "checking"}
              disabled={isManuallyDisabled || updateState.status === "checking" || updateState.status === "downloading"}
              data-testid="about-check-updates-btn"
              onRefresh={() => checkForUpdates().catch(() => undefined)}
            >
              {t("settings.update.check")}
            </RefreshButton>
            {updateState.status === "available" && updateState.downloadUrl && (
              <Button
                size="sm"
                variant="primary"
                leadingIcon={<Download size={12} />}
                data-testid="about-download-update-btn"
                onClick={() => void downloadAvailableUpdate().catch(() => undefined)}
              >
                {t("settings.update.download")}
              </Button>
            )}
            {(updateState.status === "downloaded" || updateState.status === "ready") && (
              <Button
                size="sm"
                variant="primary"
                data-testid="about-restart-update-btn"
                onClick={() => void installDownloadedUpdate().catch(() => undefined)}
              >
                {t("settings.update.restart")}
              </Button>
            )}
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">{localize("settings.about.resourcesHeading", "Resources & Diagnostics")}</h3>
      <div className="settings-group">
        {onReplayTour && (
          <div className="settings-group__row">
            <div className="settings-group__info">
              <div className="settings-group__title">{localize("settings.help.replayTour", "Replay Guided Onboarding Tour")}</div>
              <div className="settings-group__desc">{localize("settings.help.replayTourDesc", "Walk through workspace tools, composer commands, and agent panels.")}</div>
            </div>
            <div className="settings-group__control">
              <Button size="sm" variant="secondary" leadingIcon={<RotateCcw size={12} />} onClick={onReplayTour}>
                {localize("settings.help.replayBtn", "Replay")}
              </Button>
            </div>
          </div>
        )}

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.help.acpSpec", "ACP Protocol Specification")}</div>
            <div className="settings-group__desc">{localize("settings.about.acpDesc", "Agent Client Protocol specification and integration guides.")}</div>
          </div>
          <div className="settings-group__control">
            <a
              className="settings-link-btn"
              href="https://agentclientprotocol.com/"
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={12} /> {localize("settings.general.open", "Open")}
            </a>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.about.runtimePathsTitle", "Agent Configuration Paths")}</div>
            <div className="settings-group__desc">
              <code>{agentPaths.auth}</code> · <code>{agentPaths.home}</code>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
