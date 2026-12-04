/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { localize } from "@ninide/nls";
import { Button } from "@ninide/ui-primitives";
import { ThemePicker } from "@ninide/ui-theme/client";
import {
  DENSITY_LABELS,
  getDensity,
  getReduceMotion,
  setDensity,
  setReduceMotion,
  type DensityName,
} from "@ninide/ui-theme";
import { LanguagePicker, useLocale, useLocaleName } from "@ninide/ui-locale/client";
import { SlotOutlet } from "@ninide/ui-runtime/client";
import { internalReload } from "@ninide/ui-contract/pi-client";
import { casdoorWorkbenchSummary, type CasdoorWorkbenchSummary } from "@/lib/casdoor/casdoorClient";
import { setToast } from "@ninide/ui-state/toast-store";
import {
  getConversationDensity,
  getFontSize,
  listDismissedDialogKeys,
  resetDismissedDialogs,
  setConversationDensity,
  setFontSize,
  type ConversationDensityMode,
} from "../controller/settingsPreferences";
import { GeneralDataDrawer, GeneralShortcutsDrawer } from "./GeneralShortcutsCard";
import type { SettingsTabId } from "../controller/settingsNav";

export function GeneralSettingsPage({
  onNavigateTab,
  onOpenDataDirPicker,
  initialSubView,
}: {
  onNavigateTab?: (tab: SettingsTabId) => void;
  onOpenDataDirPicker?: () => void;
  initialSubView?: "shortcuts" | "data" | "none";
} = {}) {
  const locale = useLocale();
  const localeName = useLocaleName();
  const [summary, setSummary] = useState<CasdoorWorkbenchSummary | null>(null);
  const [fontSize, setFontSizeState] = useState<number>(() => getFontSize());
  const [densityName, setDensityName] = useState<DensityName>(() => getDensity());
  const [reduceMotion, setReduceMotionState] = useState<boolean>(() => getReduceMotion());
  const [convDensity, setConvDensityState] = useState<ConversationDensityMode>(() =>
    getConversationDensity(),
  );
  const [showShortcuts, setShowShortcuts] = useState(initialSubView === "shortcuts");
  const [showData, setShowData] = useState(initialSubView === "data");
  const [showDismissed, setShowDismissed] = useState(false);
  const [dismissedKeys, setDismissedKeys] = useState<string[]>(() => listDismissedDialogKeys());
  const [reloadBusy, setReloadBusy] = useState(false);

  useEffect(() => {
    void casdoorWorkbenchSummary()
      .then(setSummary)
      .catch(() => setSummary(null));
  }, []);

  useEffect(() => {
    if (initialSubView === "shortcuts") setShowShortcuts(true);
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
              onClick={() => onNavigateTab?.("account")}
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
              onClick={() => onNavigateTab?.("account")}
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
            <button
              type="button"
              role="switch"
              aria-checked={reduceMotion}
              className={"settings-switch" + (reduceMotion ? " settings-switch--on" : "")}
              onClick={() => {
                setReduceMotion(!reduceMotion);
                setReduceMotionState(getReduceMotion());
              }}
            >
              <span className="settings-switch__thumb" />
            </button>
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
              onClick={() => setShowShortcuts((v) => !v)}
              data-testid="general-shortcuts-toggle"
            >
              {showShortcuts ? localize("settings.general.hide", "Hide") : localize("settings.general.open", "Open")}
            </Button>
          </div>
        </div>
        {showShortcuts && <GeneralShortcutsDrawer />}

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
            <select
              aria-label="Conversation Density"
              className="settings-select"
              value={convDensity}
              onChange={(e) => handleConvDensityChange(e.target.value as ConversationDensityMode)}
              data-testid="conversation-density-select"
            >
              <option value="compact">{localize("settings.general.convCompact", "Compact")}</option>
              <option value="default">{localize("settings.general.convDefault", "Default")}</option>
              <option value="detailed">{localize("settings.general.convDetailed", "Detailed")}</option>
            </select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{localize("settings.general.hotReloadTitle", "System Hot-Reload")}</div>
            <div className="settings-group__desc">{localize("settings.general.hotReloadDesc", "Reload live runtime registries without restarting the workbench.")}</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <Button size="sm" variant="secondary" leadingIcon={<RefreshCw size={11} />} onClick={() => handleReload("mcp_all")} disabled={reloadBusy}>
              MCP
            </Button>
            <Button size="sm" variant="secondary" leadingIcon={<RefreshCw size={11} />} onClick={() => handleReload("skills")} disabled={reloadBusy}>
              Skills
            </Button>
            <Button size="sm" variant="secondary" leadingIcon={<RefreshCw size={11} />} onClick={() => handleReload("models")} disabled={reloadBusy}>
              Models
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
