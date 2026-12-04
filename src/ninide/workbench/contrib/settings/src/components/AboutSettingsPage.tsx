/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Copy, ExternalLink, RefreshCw, RotateCcw } from "lucide-react";
import { localize } from "@ninide/nls";
import { Button } from "@ninide/ui-primitives";
import { useLocale } from "@ninide/ui-locale/client";
import { APP_BRAND_NAME, APP_VERSION } from "@ninide/platform/app-version";
import { invoke as electronInvoke } from "@ninide/platform/electron-api";
import { useAgentPaths } from "@ninide/ui-shared/use-agent-paths";
import { setToast } from "@ninide/ui-state/toast-store";

interface AutoUpdateState {
  status: "idle" | "checking" | "available" | "not-available" | "downloading" | "downloaded" | "error";
  version?: string;
  percent?: number;
  error?: string;
}

export function AboutSettingsPage({
  onReplayTour,
}: {
  onReplayTour?: () => void;
} = {}) {
  const { t } = useLocale();
  const agentPaths = useAgentPaths();
  const [updateState, setUpdateState] = useState<AutoUpdateState>({ status: "idle" });

  useEffect(() => {
    void electronInvoke<AutoUpdateState>("app:auto-update-state")
      .then((s) => {
        if (s && typeof s === "object" && "status" in s) setUpdateState(s);
      })
      .catch(() => undefined);

    const eventsApi = (
      window as unknown as {
        api?: { events?: { on: (c: string, cb: (p: unknown) => void) => () => void } };
      }
    ).api?.events;

    const unlisteners = [
      "app:auto-update-state",
      "app:auto-update-available",
      "app:auto-update-progress",
      "app:auto-update-downloaded",
    ].map((channel) =>
      eventsApi?.on(channel, (payload: unknown) => {
        if (payload && typeof payload === "object" && "status" in (payload as Record<string, unknown>)) {
          setUpdateState(payload as AutoUpdateState);
        } else if (channel.endsWith("available") && payload && typeof payload === "object") {
          setUpdateState((prev) => ({
            ...prev,
            status: "available",
            version: (payload as { version?: string }).version,
          }));
        } else if (channel.endsWith("progress") && payload && typeof payload === "object") {
          setUpdateState((prev) => ({
            ...prev,
            status: "downloading",
            percent: (payload as { percent?: number }).percent,
          }));
        } else if (channel.endsWith("downloaded")) {
          setUpdateState((prev) => ({ ...prev, status: "downloaded" }));
        }
      }),
    );

    return () => unlisteners.forEach((fn) => fn?.());
  }, []);

  const updateLabel =
    updateState.status === "checking"
      ? t("settings.update.checking")
      : updateState.status === "available"
        ? t("settings.update.available", { version: updateState.version ?? "" })
        : updateState.status === "downloading"
          ? t("settings.update.downloading", { percent: Math.round(updateState.percent ?? 0) })
          : updateState.status === "downloaded"
            ? t("settings.update.downloaded")
            : updateState.status === "error"
              ? t("settings.update.error", { error: updateState.error ?? "" })
              : updateState.status === "not-available"
                ? t("settings.update.upToDate")
                : t("settings.update.check");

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

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{t("settings.update.title")}</div>
            <div className="settings-group__desc">{updateLabel}</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<RefreshCw size={12} />}
              disabled={updateState.status === "checking" || updateState.status === "downloading"}
              onClick={() => void electronInvoke("app:check-updates").catch(() => undefined)}
            >
              {t("settings.update.check")}
            </Button>
            {updateState.status === "downloaded" && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => void electronInvoke("app:install-updates").catch(() => undefined)}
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
