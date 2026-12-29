/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@app/nls";
import { Button, RefreshButton, Select, Switch } from "@app/primitives";
import { ThemePicker } from "@app/theme/client";
import {
  DENSITY_LABELS,
  getDensity,
  getReduceMotion,
  setDensity,
  setReduceMotion,
  type DensityName,
} from "@app/theme";
import { LanguagePicker, useLocale, useLocaleName } from "@app/locale/client";
import { SlotOutlet } from "@app/runtime/client";
import {
  internalReload,
  settingsExportBundle,
  settingsImportBundle,
} from "@app/contract/ninsorAgentClient";
import {
  getLastActiveUpdateMode,
  getUpdateSnapshotState,
  setUpdateConfiguration,
  subscribeUpdateSnapshot,
  type IUpdateSnapshot,
} from "@app/platform/updateClient";
import { casdoorOpenManagement, casdoorWorkbenchSummary, type CasdoorWorkbenchSummary } from "@/lib/casdoor/casdoorClient";
import { setToast } from "@app/state/toastStore";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import {
  getConversationDensity,
  getFontSize,
  getToastNotificationsEnabled,
  listDismissedDialogKeys,
  resetDismissedDialogs,
  setConversationDensity,
  setFontSize,
  setToastNotificationsEnabled,
  type ConversationDensityMode,
} from "../controller/settingsPreferences";
import { GeneralDataDrawer } from "./GeneralShortcutsCard";
import type { SettingsTabId } from "../controller/settingsNav";

export function GeneralSettingsPage({
  onNavigateTab,
  onOpenDataDirPicker,
  initialSubView,
}: {
  onNavigateTab?: (tab: SettingsTabId) => void;
  onOpenDataDirPicker?: () => void;
  initialSubView?: "data" | "none";
} = {}) {
  const locale = useLocale();
  const localeName = useLocaleName();
  const [summary, setSummary] = useState<CasdoorWorkbenchSummary | null>(null);
  const [fontSize, setFontSizeState] = useState<number>(() => getFontSize());
  const [densityName, setDensityName] = useState<DensityName>(() => getDensity());
  const [reduceMotion, setReduceMotionState] = useState<boolean>(() => getReduceMotion());
  const [toastNotifications, setToastNotificationsState] = useState<boolean>(() =>
    getToastNotificationsEnabled(),
  );
  const [convDensity, setConvDensityState] = useState<ConversationDensityMode>(() =>
    getConversationDensity(),
  );
  const [showData, setShowData] = useState(initialSubView === "data");
  const [showDismissed, setShowDismissed] = useState(false);
  const [dismissedKeys, setDismissedKeys] = useState<string[]>(() => listDismissedDialogKeys());
  const [reloadBusy, setReloadBusy] = useState(false);
  const [updateSnapshot, setUpdateSnapshot] = useState<IUpdateSnapshot>(() => getUpdateSnapshotState());
  const authVersion = useLiveStatusStore((s) => s.authVersion);

  useEffect(() => subscribeUpdateSnapshot(setUpdateSnapshot), []);

  useEffect(() => {
    void casdoorWorkbenchSummary()
      .then(setSummary)
      .catch(() => setSummary(null));
  }, [authVersion]);

  useEffect(() => {
    if (initialSubView === "data") setShowData(true);
  }, [initialSubView]);

  useEffect(() => {
    setFontSize(fontSize);
  }, [fontSize]);

  const handleConvDensityChange = (mode: ConversationDensityMode) => {
    setConversationDensity(mode);
    setConvDensityState(mode);
  };

  const handleResetDialogs = () => {
    const count = resetDismissedDialogs();
    setDismissedKeys(listDismissedDialogKeys());
    setToast(
      count > 0
        ? localize("settings.general.dialogsResetCount", "Restored {0} hidden dialog(s).", count)
        : localize("settings.general.dialogsNoneHidden", "No hidden dialogs were stored."),
    );
  };

  const handleReload = async (kind: "mcp_all" | "skills" | "models") => {
    setReloadBusy(true);
    try {
      await internalReload(kind);
      setToast(localize("settings.general.reloadOk", "Reloaded {0} configuration.", kind));
    } catch (e) {
      setToast(String(e).replace(/^Error:\s*/, ""));
    } finally {
      setReloadBusy(false);
    }
  };

  const isSignedIn = summary?.status === "signed_in" && Boolean(summary.identity);
  const accountSubtitle = isSignedIn
    ? `${summary?.identity?.displayName ?? summary?.identity?.subject} (${summary?.identity?.organizations[0] ?? "Personal Workspace"})`
    : localize("settings.general.accountLocalDesc", "Manage identity, tenant workspace, and credits");

  return (
    <div className="settings-section" data-testid="settings-page-general">
      <h2 className="settings-section__title">{localize("settings.nav.general", "General")}</h2>
      <p className="settings-section__desc">
        {localize("settings.general.desc", "Configure workspace defaults, appearance, typography, and startup behavior.")}
      </p>

      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.general.accountRowTitle", "Account")}</div>
            <div className="settings-group__desc">{accountSubtitle}</div>
          </div>
          <div className="settings-group__control">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void casdoorOpenManagement()}
              data-testid="general-open-account-btn"
            >
              {localize("settings.general.open", "Open")}
            </Button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">
              {isSignedIn
                ? localize("settings.general.planActiveTitle", "Workspace Plan & Credits")
                : localize("settings.general.planConnectTitle", "Connect Workspace Account")}
            </div>
            <div className="settings-group__desc">
              {isSignedIn
                ? localize("settings.general.planActiveDesc", "Manage tenant subscription quota, credit balance, and billing ledger.")
                : localize("settings.general.planConnectDesc", "Sign in with Casdoor for enterprise quotas, shared catalogs, and credit billing.")}
            </div>
          </div>
          <div className="settings-group__control">
            <Button
              size="sm"
              variant="primary"
              onClick={() => void casdoorOpenManagement()}
            >
              {isSignedIn
                ? localize("settings.general.managePlan", "Manage")
                : localize("settings.general.signIn", "Sign In")}
            </Button>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">{localize("settings.general.preferencesHeading", "Preferences")}</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.general.themeTitle", "Theme")}</div>
            <div className="settings-group__desc">{localize("settings.general.themeDesc", "Switch between light, dark, or system workbench themes.")}</div>
          </div>
          <div className="settings-group__control">
            <SlotOutlet name="settings.appearance.theme" fallback={<ThemePicker compact={false} />} />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.general.languageTitle", "Language")}</div>
            <div className="settings-group__desc">{localize("settings.general.languageDesc", "Select interface language pack.")}</div>
          </div>
          <div className="settings-group__control">
            <SlotOutlet
              name="settings.appearance.language"
              props={{ currentLocale: localeName }}
              fallback={<LanguagePicker />}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.general.fontSizeTitle", "Interface Font Size")}</div>
            <div className="settings-group__desc">
              {localize("settings.general.fontSizeDesc", "Base UI typography scale ({0}px).", fontSize)}
            </div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <input
              type="range"
              aria-label="Font Size"
              min={11}
              max={18}
              value={fontSize}
              onChange={(e) => setFontSizeState(Number(e.target.value))}
            />
            <Button size="sm" variant="secondary" onClick={() => setFontSizeState(13)}>
              {localize("settings.general.reset", "Reset")}
            </Button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{locale.t("settings.display.density")}</div>
            <div className="settings-group__desc">{locale.t("settings.display.densityHint")}</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            {(Object.keys(DENSITY_LABELS) as DensityName[]).map((name) => (
              <Button
                key={name}
                size="sm"
                variant={densityName === name ? "primary" : "secondary"}
                aria-pressed={densityName === name}
                onClick={() => {
                  setDensity(name);
                  setDensityName(getDensity());
                }}
              >
                {name === "compact"
                  ? locale.t("settings.display.compact")
                  : name === "relaxed"
                    ? locale.t("settings.display.relaxed")
                    : locale.t("settings.display.standard")}
              </Button>
            ))}
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{locale.t("settings.display.reduceMotion")}</div>
            <div className="settings-group__desc">{locale.t("settings.display.reduceMotionHint")}</div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={reduceMotion}
              aria-label={locale.t("settings.display.reduceMotion")}
              onCheckedChange={(checked) => {
                setReduceMotion(checked);
                setReduceMotionState(getReduceMotion());
              }}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">
              {localize("settings.update.autoEnabled", "Automatic updates")}
            </div>
            <div className="settings-group__desc">
              {localize(
                "settings.update.autoEnabledDesc",
                "Automatically check for updates in the background and prompt when ready.",
              )}
            </div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={updateSnapshot.config.mode !== "none"}
              aria-label={localize("settings.update.autoEnabled", "Automatic updates")}
              data-testid="general-auto-update-toggle"
              onCheckedChange={(checked) => {
                const nextMode = checked ? getLastActiveUpdateMode() : "none";
                void setUpdateConfiguration({ mode: nextMode }).catch((err) =>
                  setToast(err instanceof Error ? err.message : String(err)),
                );
              }}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">
              {localize("settings.general.notificationsTitle", "Status & Error Notifications")}
            </div>
            <div className="settings-group__desc">
              {localize(
                "settings.general.notificationsDesc",
                "Show status and error notification popups in the bottom-right corner. Off by default.",
              )}
            </div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={toastNotifications}
              aria-label={localize("settings.general.notificationsTitle", "Status & Error Notifications")}
              data-testid="general-notifications-toggle"
              onCheckedChange={(next) => {
                setToastNotificationsEnabled(next);
                setToastNotificationsState(next);
              }}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.shortcuts.title", "Keyboard Shortcuts")}</div>
            <div className="settings-group__desc">{localize("settings.shortcuts.desc", "View and reset built-in keyboard bindings.")}</div>
          </div>
          <div className="settings-group__control">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigateTab?.("shortcuts")}
              data-testid="general-shortcuts-open"
            >
              {localize("settings.general.open", "Open")}
            </Button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.data.title", "Data Directory & Backup")}</div>
            <div className="settings-group__desc">{localize("settings.data.subtitle", "Inspect local paths, create backups, or clear session cache.")}</div>
          </div>
          <div className="settings-group__control">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowData((v) => !v)}
              data-testid="general-data-toggle"
            >
              {showData ? localize("settings.general.hide", "Hide") : localize("settings.general.manage", "Manage")}
            </Button>
          </div>
        </div>
        {showData && <GeneralDataDrawer onOpenDataDirPicker={onOpenDataDirPicker} />}

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.general.resetDialogsTitle", "Reset \"Don't Ask Again\" Dialogs")}</div>
            <div className="settings-group__desc">{localize("settings.general.resetDialogsDesc", "Restore warnings and onboarding tips ({0} stored).", dismissedKeys.length)}</div>
          </div>
          <div className="settings-group__control">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setDismissedKeys(listDismissedDialogKeys());
                setShowDismissed((v) => !v);
              }}
            >
              {showDismissed ? localize("settings.general.hide", "Hide") : localize("settings.general.show", "Show")}
            </Button>
          </div>
        </div>
        {showDismissed && (
          <div className="settings-inline-drawer">
            <p className="settings-hint">
              {dismissedKeys.length > 0
                ? localize("settings.general.storedKeysList", "Stored flags: {0}", dismissedKeys.join(", "))
                : localize("settings.general.noStoredKeys", "No hidden dialog flags stored.")}
            </p>
            <div className="settings-actions">
              <Button size="sm" variant="secondary" onClick={handleResetDialogs}>
                {localize("settings.general.restoreAllDialogs", "Restore All Dialogs")}
              </Button>
            </div>
          </div>
        )}
      </div>

      <h3 className="settings-group-heading">{localize("settings.general.conversationHeading", "Conversation & Runtime")}</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.general.convDensityTitle", "Conversation Density")}</div>
            <div className="settings-group__desc">{localize("settings.general.convDensityDesc", "Control how much detail Agent tool calls render in turns.")}</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Conversation Density"
              className="settings-select"
              value={convDensity}
              onValueChange={(val) => handleConvDensityChange(val as ConversationDensityMode)}
              data-testid="conversation-density-select"
            >
              <option value="compact">{localize("settings.general.convCompact", "Compact")}</option>
              <option value="default">{localize("settings.general.convDefault", "Default")}</option>
              <option value="detailed">{localize("settings.general.convDetailed", "Detailed")}</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.general.hotReloadTitle", "System Hot-Reload")}</div>
            <div className="settings-group__desc">{localize("settings.general.hotReloadDesc", "Reload live runtime registries without restarting the workbench.")}</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <RefreshButton size="sm" variant="secondary" iconSize={11} onRefresh={() => handleReload("mcp_all")} disabled={reloadBusy}>
              MCP
            </RefreshButton>
            <RefreshButton size="sm" variant="secondary" iconSize={11} onRefresh={() => handleReload("skills")} disabled={reloadBusy}>
              Skills
            </RefreshButton>
            <RefreshButton size="sm" variant="secondary" iconSize={11} onRefresh={() => handleReload("models")} disabled={reloadBusy}>
              Models
            </RefreshButton>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Settings Portability (Secret-Redacted)</div>
            <div className="settings-group__desc">Export or import non-secret model routing and runtime settings JSON cleanly across devices.</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void settingsExportBundle()
                  .then(async (bundle) => {
                    await navigator.clipboard.writeText(JSON.stringify(bundle, null, 2));
                    setToast("Exported redacted settings bundle JSON to clipboard.");
                  })
                  .catch((err) => setToast(err instanceof Error ? err.message : "Export failed"));
              }}
            >
              Copy Export JSON
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard
                  .readText()
                  .then(async (raw) => {
                    const parsed = JSON.parse(raw) as Record<string, unknown>;
                    await settingsImportBundle(parsed);
                    setToast("Imported settings bundle and synced live config.");
                  })
                  .catch(() => setToast("Clipboard does not contain valid settings bundle JSON."));
              }}
            >
              Import Clipboard
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
