/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { localize } from "@ninide/nls";
import {
  Type,
  Languages,
  Folder,
  HardDrive,
  Trash2,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Shield,
} from "lucide-react";
import { ThemePicker } from "@ninide/ui-theme/client";
import { invoke as electronInvoke } from "@ninide/platform/electron-api";
import {
  DENSITY_LABELS,
  getDensity,
  getReduceMotion,
  setDensity,
  setReduceMotion,
  type DensityName,
} from "@ninide/ui-theme";
import { LanguagePicker, useLocale, useLocaleName } from "@ninide/ui-locale/client";
import { SlotOutlet, microkernelSnapshot, type MicrokernelSnapshot } from "@ninide/ui-runtime/client";
import { Skeleton } from "@ninide/ui-primitives";
import {
  agentsDefaultsGet,
  agentsDefaultsSave,
  agentsList,
  commandsList,
  piAuthStatus,
  piGetExecutionScope,
  piSetExecutionScope,
  type ExecutionScope,
  internalReload,
  mcpList,
  permissionList,
  providersList,
  flattenModels,
  skillsList,
  type AuthStatus,
  type ModelOptionRow,
} from "@ninide/ui-contract/pi-client";
import {
  casdoorStatus,
  casdoorWorkbenchSummary,
  casdoorLoginCapabilities,
  casdoorLogin,
  casdoorRefresh,
  casdoorLogout,
  casdoorSelectTenant,
  casdoorOpenManagement,
  casdoorSaveConfig,
  casdoorAddUser,
  casdoorUpdateUser,
  casdoorDeleteUser,
  casdoorInviteUser,
  casdoorListAccountLinking,
  casdoorUnlinkAccount,
  casdoorGetOrganization,
  casdoorListUserSessions,
  casdoorDeleteSession,
  casdoorDeleteAllSessions,
  casdoorIntrospectToken,
  casdoorListWebhookSubscriptions,
  casdoorUpdateWebhookSubscriptions,
  CASDOOR_WEBHOOK_EVENT_TYPES,
  casdoorAddRole,
  casdoorUpdateRole,
  casdoorAddPermission,
  casdoorUpdatePermission,
  casdoorDeleteRole,
  casdoorDeletePermission,
  casdoorAddOrganization,
  casdoorUpdateOrganization,
  casdoorDeleteOrganization,
  casdoorAddGroup,
  casdoorUpdateGroup,
  casdoorDeleteGroup,
  casdoorAddRule,
  casdoorAuthorizeResource,
  casdoorUpdateRule,
  casdoorDeleteRule,
  casdoorListAudit,
  casdoorGetTenantPolicy,
  casdoorUpdateTenantPolicy,
  casdoorListTenantAudit,
  casdoorSetMemberRevocation,
  casdoorListMemberRevocations,
  casdoorGatewayHealth,
  casdoorTenantHealth,
  casdoorGetCredits,
  casdoorListCreditLedger,
  casdoorGetAiCapabilities,
  casdoorGetCommercialModelCatalog,
  casdoorDeliverWebhook,
  type CasdoorSessionView,
  type CasdoorWorkbenchSummary,
  type CasdoorAuditEvent,
  type CasdoorWebhookEvent,
  type CasdoorWebhookEventType,
} from "@/lib/casdoor/casdoorClient";
import type { CasdoorTenantPolicy } from "@ninide/auth-casdoor";
import type { CasdoorMemberRevocation } from "@ninide/auth-casdoor";
import type { CasdoorGatewayHealth, CasdoorTenantHealth } from "@ninide/auth-casdoor";
import type { CasdoorCreditAccount, CasdoorCreditLedgerEntry } from "@ninide/auth-casdoor";
import type { CasdoorAiCapabilities } from "@ninide/auth-casdoor";
import type { CasdoorCommercialModelCatalog } from "@ninide/auth-casdoor";
import type { CasdoorLoginCapabilities } from "@ninide/auth-casdoor";
import {
  casdoorListGroups,
  casdoorListOrganizations,
  casdoorListPermissions,
  casdoorListRoles,
  casdoorListRules,
  casdoorListUsers,
  type CasdoorGroupSummary,
  type CasdoorOrganizationSummary,
  type CasdoorPermissionSummary,
  type CasdoorRoleSummary,
  type CasdoorRuleSummary,
  type CasdoorUserSummary,
} from "@/lib/casdoor/casdoorClient";
import { useAgentPaths } from "@ninide/ui-shared/use-agent-paths";
import { listen } from "@ninide/platform/electron-api";
import { confirm, invoke, save } from "@ninide/platform/electron-api";
import { setToast } from "@ninide/ui-state/toast-store";
import type {
  AgentDefaults,
  AgentEntry,
  McpServerEntry,
  PermissionRule,
  SkillInfo,
  SlashCommand,
} from "@ninide/shared-types";

const FONT_KEY = "ninide.fontSize";
const SHORTCUTS_KEY = "ninide.shortcuts";

const DEFAULT_SHORTCUTS: { key: string; action: string }[] = [
  { key: "Ctrl/Cmd + N", action: "New Task" },
  { key: "Ctrl/Cmd + K", action: "Search Sessions" },
  { key: "Ctrl/Cmd + ,", action: "Open Settings" },
  { key: "Ctrl/Cmd + B", action: "Toggle Sidebar" },
  { key: "Ctrl/Cmd + Enter", action: "Send Message" },
  { key: "Shift + Enter", action: "New Line" },
  { key: "Esc", action: "Stop Generating / Close Dialog" },
  { key: "/ ", action: "Trigger Skill / Command Completion" },
  { key: "@ ", action: "Reference File in Context" },
];

function SectionShell({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="settings-section">
      <h2 className="settings-section__title">{title}</h2>
      {desc && <p className="settings-section__desc">{desc}</p>}
      <div className="settings-section__body">{children}</div>
    </div>
  );
}

export function PersonalizeSettingsPanel() {
  const locale = useLocale();

  const [densityName, setDensityName] = useState<DensityName>(() => getDensity());
  const [reduceMotion, setReduceMotionState] = useState<boolean>(() => getReduceMotion());
  const forceDisplaySection = useCallback(() => {
    setDensityName(getDensity());
    setReduceMotionState(getReduceMotion());
  }, []);
  const [fontSize, setFontSize] = useState<number>(() => {
    const saved = localStorage.getItem(FONT_KEY);
    return saved ? Number(saved) : 13;
  });
  const localeName = useLocaleName();

  useEffect(() => {
    localStorage.setItem(FONT_KEY, String(fontSize));
    document.documentElement.style.setProperty("--ninide-font-size", `${fontSize}px`);
    document.body.style.fontSize = `${fontSize}px`;
  }, [fontSize]);

  return (
    <SectionShell
      title="Personalization"
      desc="Customize appearance, language, and font size. Theme and language changes take effect immediately."
    >
      <div className="settings-row">
        <div className="settings-row__label">
          <span>Theme</span>
          <span className="settings-row__hint">Light, dark, or follow your system.</span>
        </div>
        <div className="settings-row__control" style={{ marginLeft: "auto" }}>
          <SlotOutlet
            name="settings.appearance.theme"
            fallback={<ThemePicker compact={false} />}
          />
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-row__label">
          <Languages size={16} />
          <span>Language</span>
          <span className="settings-row__hint">English by default; language packs extensible.</span>
        </div>
        <div className="settings-row__control" style={{ marginLeft: "auto" }}>
          <SlotOutlet
            name="settings.appearance.language"
            props={{ currentLocale: localeName }}
            fallback={<LanguagePicker />}
          />
        </div>
      </div>

      {null}
      <div className="settings-row">
        <div className="settings-row__label">
          <Type size={16} />
          <span>Font Size</span>
          <span className="settings-row__hint">({fontSize}px)</span>
        </div>
        <div className="settings-row__control">
          <input
            type="range"
            min={11}
            max={18}
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
          />
          <button className="settings-reset" onClick={() => setFontSize(13)}>
            Reset
          </button>
        </div>
      </div>

      {null}
      <div className="settings-row">
        <div className="settings-row__label">
          <span>{locale.t("settings.display.density")}</span>
          <span className="settings-row__hint">{locale.t("settings.display.densityHint")}</span>
        </div>
        <div className="settings-row__control" style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {(Object.keys(DENSITY_LABELS) as DensityName[]).map((name) => (
            <button
              key={name}
              type="button"
              className={"settings-density__btn" + (getDensity() === name ? " settings-density__btn--active" : "")}
              aria-pressed={getDensity() === name}
              onClick={() => {
                setDensity(name);
                forceDisplaySection();
              }}
            >
              {name === "compact" ? locale.t("settings.display.compact") : name === "relaxed" ? locale.t("settings.display.relaxed") : locale.t("settings.display.standard")}
            </button>
          ))}
        </div>
      </div>

      {null}
      <div className="settings-row">
        <div className="settings-row__label">
          <span>{locale.t("settings.display.reduceMotion")}</span>
          <span className="settings-row__hint">{locale.t("settings.display.reduceMotionHint")}</span>
        </div>
        <div className="settings-row__control" style={{ marginLeft: "auto" }}>
          <button
            type="button"
            className={"settings-density__btn" + (reduceMotion ? " settings-density__btn--active" : "")}
            aria-pressed={reduceMotion}
            onClick={() => {
              setReduceMotion(!reduceMotion);
              forceDisplaySection();
            }}
          >
            {reduceMotion ? locale.t("settings.display.reduceMotionOn") : locale.t("settings.display.reduceMotionOff")}
          </button>
        </div>
      </div>

    </SectionShell>
  );
}

export function ShortcutsSettingsPanel() {
  const [shortcuts, setShortcuts] = useState<{ key: string; action: string }[]>(() => {
    try {
      const saved = localStorage.getItem(SHORTCUTS_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
       
    }
    return DEFAULT_SHORTCUTS;
  });

  useEffect(() => {
    localStorage.setItem(SHORTCUTS_KEY, JSON.stringify(shortcuts));
  }, [shortcuts]);

  return (
    <SectionShell
      title="Keyboard Shortcuts"
      desc="Built-in keyboard shortcuts. Stored locally on this device."
    >
      <ul className="shortcuts-list">
        {shortcuts.map((s, i) => (
          <li key={i} className="shortcuts-list__row">
            <span className="shortcuts-list__action">{s.action}</span>
            <kbd className="shortcuts-list__key">{s.key}</kbd>
          </li>
        ))}
      </ul>
      <button
        className="settings-reset"
        onClick={() => setShortcuts(DEFAULT_SHORTCUTS)}
      >
        {localize("settings.shortcuts.resetDefault", "Reset to Defaults")}
      </button>
    </SectionShell>
  );
}

export function HelpSettingsPanel({

  onReplayTour,
}: {
  onReplayTour?: () => void;
} = {}) {
  const locale = useLocale();
  const agentPaths = useAgentPaths();
   
  const [updateState, setUpdateState] = useState<{
    status: "idle" | "checking" | "available" | "not-available" | "downloading" | "downloaded" | "error";
    version?: string;
    percent?: number;
    error?: string;
  }>({ status: "idle" });
  useEffect(() => {
    void electronInvoke<{ status: typeof updateState }>("app:auto-update-state").then((s) => {
      if (s && typeof s === "object" && "status" in s) setUpdateState(s as unknown as typeof updateState);
    }).catch(() => undefined);
    const off = [
      "app:auto-update-state",
      "app:auto-update-available",
      "app:auto-update-progress",
      "app:auto-update-downloaded",
    ].map((channel) =>
       
      (window as unknown as { api?: { events?: { on: (c: string, cb: (p: unknown) => void) => () => void } } }).api?.events?.on(channel, (payload: unknown) => {
        if (payload && typeof payload === "object" && "status" in (payload as Record<string, unknown>)) {
          setUpdateState(payload as typeof updateState);
        } else if (channel.endsWith("available") && payload && typeof payload === "object") {
          setUpdateState((prev) => ({ ...prev, status: "available", version: (payload as { version?: string }).version }));
        } else if (channel.endsWith("progress") && payload && typeof payload === "object") {
          setUpdateState((prev) => ({ ...prev, status: "downloading", percent: (payload as { percent?: number }).percent }));
        } else if (channel.endsWith("downloaded")) {
          setUpdateState((prev) => ({ ...prev, status: "downloaded" }));
        }
      }),
    );
    return () => off.forEach((fn) => fn?.());
  }, []);
  const t = locale.t;
  const updateLabel =
    updateState.status === "checking" ? t("settings.update.checking")
    : updateState.status === "available" ? t("settings.update.available", { version: updateState.version ?? "" })
    : updateState.status === "downloading" ? t("settings.update.downloading", { percent: Math.round(updateState.percent ?? 0) })
    : updateState.status === "downloaded" ? t("settings.update.downloaded")
    : updateState.status === "error" ? t("settings.update.error", { error: updateState.error ?? "" })
    : updateState.status === "not-available" ? t("settings.update.upToDate")
    : t("settings.update.check");
  return (
    <SectionShell title="About" desc="Version, documentation, and support resources for NinIDE.">
      <div className="settings-row">
        <div className="settings-row__label">
          <span>{t("settings.update.title")}</span>
          <span className="settings-row__hint">{updateLabel}</span>
        </div>
        <div className="settings-row__control" style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button
            type="button"
            className="settings-btn"
            disabled={updateState.status === "checking" || updateState.status === "downloading"}
            onClick={() => void electronInvoke("app:check-updates").catch(() => undefined)}
          >
            {t("settings.update.check")}
          </button>
          {updateState.status === "downloaded" && (
            <button
              type="button"
              className="settings-btn settings-btn--primary"
              onClick={() => void electronInvoke("app:install-updates").catch(() => undefined)}
            >
              {t("settings.update.restart")}
            </button>
          )}
        </div>
      </div>
      <ul className="help-list">
        <li>
          <ExternalLink size={14} />
          <a href="https://github.com/openai/openai-cookbook" target="_blank" rel="noreferrer">
            {localize("settings.help.docs", "NinIDE / Pi Documentation")}
          </a>
        </li>
        <li>
          <ExternalLink size={14} />
          <a
            href="https://agentclientprotocol.com/"
            target="_blank"
            rel="noreferrer"
          >
            {localize("settings.help.acpSpec", "ACP Protocol Specification")}
          </a>
        </li>
        <li>
          <ExternalLink size={14} />
          <span>
            {localize("settings.help.piCorePath", "Pi core path:")} <code>vendor/pi-build</code> (submodule)
          </span>
        </li>
      </ul>
      <p className="settings-hint">
        {localize("settings.help.troubleshootHeading", "Troubleshooting:")}
        <br />
        1. {localize("settings.help.troubleshootAuth", "Check that")} <code>{agentPaths.auth}</code> {localize("settings.help.troubleshootAuthSuffix", "exists (run pi login)")}
        <br />
        2. {localize("settings.help.troubleshootProvider", "Ensure at least one provider is configured in the Models tab")}
        <br />
        3. {localize("settings.help.troubleshootRestart", "Restart NinIDE and try again")}
      </p>
      {onReplayTour && (
        <div className="settings-actions">
          <button
            type="button"
            className="settings-btn"
            onClick={onReplayTour}
            data-testid="replay-tour"
          >
            <RotateCcw size={14} /> {localize("settings.help.replayTour", "Replay Onboarding Tour")}
          </button>
          <p className="settings-hint">
            {localize("settings.help.replayTourHint", "Replays the onboarding wizard and tour from the first screen without resetting your theme, models, or data directory.")}
          </p>
        </div>
      )}
    </SectionShell>
  );
}

const EXECUTION_SCOPE_OPTIONS: ReadonlyArray<{
  id: ExecutionScope;
  label: string;
  hint: string;
}> = [
  {
    id: "full_access",
    label: "Full Access",
    hint: "Full Access: Agents have unrestricted access to all tools, files, and terminal commands without asking for permission.",
  },
  {
    id: "ask",
    label: "Ask",
    hint: "Ask: Agents prompt for permission before running terminal commands or modifying files.",
  },
];

export function SecuritySettingsPanel() {
  const [rules, setRules] = useState<PermissionRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [executionScope, setExecutionScope] = useState<ExecutionScope>("ask");

  useEffect(() => {
    void piGetExecutionScope().then(setExecutionScope);
    const onScopeChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ scope?: ExecutionScope }>).detail;
      if (detail?.scope) {
        setExecutionScope(detail.scope);
      }
    };
    window.addEventListener("ninide:execution-scope-changed", onScopeChanged);
    permissionList()
      .then(setRules)
      .catch(() => setRules([]))
      .finally(() => setLoading(false));
    return () => window.removeEventListener("ninide:execution-scope-changed", onScopeChanged);
  }, []);

  const handleSelectScope = async (next: ExecutionScope) => {
    if (next === executionScope) return;
    const saved = await piSetExecutionScope(next);
    setExecutionScope(saved);
  };

  const activeScopeMeta =
    EXECUTION_SCOPE_OPTIONS.find((opt) => opt.id === executionScope) ?? EXECUTION_SCOPE_OPTIONS[1];

  return (
    <SectionShell
      title="Security Center"
      desc="Tool execution permissions, Windows desktop scope, and folder trust rules."
    >
      <div className="settings-row">
        <div className="settings-row__label">
          <Shield size={16} />
          <span>Execution Scope</span>
        </div>
        <div className="settings-row__control" style={{ display: "inline-flex", flexWrap: "wrap", gap: 6 }}>
          {EXECUTION_SCOPE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={"btn " + (executionScope === opt.id ? "btn--primary" : "btn--ghost")}
              onClick={() => void handleSelectScope(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <p className="settings-hint">{activeScopeMeta.hint}</p>
      <div className="settings-row">
        <div className="settings-row__label">
          <Shield size={16} />
          <span>{localize("settings.security.configuredRules", "Configured Rules")}</span>
        </div>
        <div className="settings-row__control">
          {loading ? <Skeleton width={70} height={13} borderRadius={4} /> : localize("settings.security.ruleCount", "{0} rules", rules.length)}
        </div>
      </div>
      {loading ? (
        <ul className="rules-list" aria-busy="true" role="status">
          {Array.from({ length: 4 }, (_, index) => (
            <li key={index} className="rules-list__item" aria-hidden="true">
              <Skeleton height={20} />
            </li>
          ))}
        </ul>
      ) : rules.length > 0 ? (
        <ul className="rules-list">
          {rules.map((r, i) => (
            <li key={i} className={`rules-list__item rules-list__item--${r.action}`}>
              <span className="rules-list__action">{r.action}</span>
              <span className="rules-list__tool">{r.tool}</span>
              {r.pattern && <span className="rules-list__pattern">{r.pattern}</span>}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="settings-hint">
        {localize("settings.security.evalOrderPrefix", "Pi evaluation order:")} <code>deny</code> &gt; <code>ask</code> &gt; <code>allow</code>.{" "}
        {localize("settings.security.restartNote", "Restart pi for changes to take effect.")}
      </p>
    </SectionShell>
  );
}

export function DataSettingsPanel({ onOpenDataDirPicker }: { onOpenDataDirPicker?: () => void } = {}) {

  const [dataDir, setDataDir] = useState<{ path: string; isOverridden: boolean } | null>(null);

  const agentPaths = useAgentPaths();
  const piHome = agentPaths.home;

  useEffect(() => {
    invoke<{ path: string; isOverridden: boolean }>("host:data-dir", undefined)
      .then((described) => setDataDir({ path: described.path, isOverridden: described.isOverridden }))
      .catch(() => setDataDir(null));
  }, []);

  const handleClearSessions = async () => {

    if (
      !(await confirm(
        localize("settings.data.clearSessionsConfirm", "Clear local session cache? This only affects sidebar display; pi history under {0}/ will not be deleted.", agentPaths.sessions),
        { tone: "warning", confirmLabel: localize("settings.data.clearAction", "Clear") },
      ))
    ) {
      return;
    }
    await invoke("agent:session-metadata-clear");

    setToast(localize("settings.data.clearSessionsToast", "Cleared local session cache; the session list will reload on next refresh."));
  };

  return (
    <SectionShell title="Data Management" desc="Local storage, caches, and application data directories.">
      <div className="settings-row">
        <div className="settings-row__label">
          <HardDrive size={16} />
          <span>{localize("settings.data.dataDir", "Data Directory")}</span>
        </div>
        <div className="settings-row__control">
          {dataDir ? (
            <code title={dataDir.path}>
              {dataDir.path}
              {dataDir.isOverridden ? localize("settings.data.overriddenSuffix", " (custom)") : ""}
            </code>
          ) : (
            <Skeleton width={160} height={13} borderRadius={4} />
          )}
        </div>
      </div>
      {onOpenDataDirPicker && (
        <div className="settings-actions">
          <button className="settings-btn" onClick={onOpenDataDirPicker}>
            <Folder size={14} /> {localize("settings.data.changeDataDir", "Change Data Directory")}
          </button>
        </div>
      )}
      <div className="settings-row">
        <div className="settings-row__label">
          <Folder size={16} />
          <span>{localize("settings.data.piDataDir", "Pi Data Directory")}</span>
        </div>
        <div className="settings-row__control">
          <code>{piHome}</code>
        </div>
      </div>
      {null}
      {agentPaths.resolved && agentPaths.piAgentDir ? (
        <div className="settings-row">
          <div className="settings-row__label">
            <Folder size={16} />
            <span>{localize("settings.data.piEngineActualDir", "Pi Engine Actual Directory")}</span>
          </div>
          <div className="settings-row__control">
            {agentPaths.piAgentDir === piHome ? (
              <code title={agentPaths.piAgentDir}>{agentPaths.piAgentDir}</code>
            ) : (
              <code
                className="settings-code--warn"
                title={localize("settings.data.piDirMismatchTitle", "The pi engine getAgentDir() differs from the app agent root; some data may be written to another directory.")}
              >
                {agentPaths.piAgentDir}{localize("settings.data.piDirMismatchSuffix", " (differs from above)")}
              </code>
            )}
          </div>
        </div>
      ) : null}
      <div className="settings-actions">
        <button
          className="settings-btn settings-btn--danger"
          onClick={handleClearSessions}
        >
          <Trash2 size={14} /> {localize("settings.data.clearSessionCache", "Clear Local Session Cache")}
        </button>
      </div>
      <p className="settings-hint">
        {localize("settings.data.deleteHistoryHint", "To permanently delete a session from history, right-click it in the sidebar and choose Delete.")}
      </p>

      {null}
      <BackupRestoreRow piHome={piHome} />
    </SectionShell>
  );
}

function BackupRestoreRow({ piHome }: { piHome: string }) {
  const locale = useLocale();
  const t = locale.t;
  const [busy, setBusy] = useState<"backup" | "restore" | null>(null);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [pendingRestart, setPendingRestart] = useState(false);

  const handleBackup = async () => {
    setBusy("backup");
    try {
      const result = await invoke<{ path: string; schemaVersion: number }>("storage:backup-create", undefined);
      setLastBackup(result.path);
      setToast(t("settings.backup.ok", { path: result.path }));
    } catch (e) {
      setToast(t("settings.backup.failed", { error: String(e).replace(/^Error:\s*/, "") }));
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async () => {
    const backupPath = lastBackup?.trim();
    if (!backupPath) {
      setToast(t("settings.backup.needBackupFirst"));
      return;
    }
    if (
      !(await confirm(
        t("settings.backup.confirmRestore"),
        { tone: "warning", confirmLabel: t("settings.backup.restore") },
      ))
    ) {
      return;
    }
    setBusy("restore");
    try {
      const result = await invoke<{ ok: true; requiresRestart: boolean }>("storage:backup-restore", {
        backupPath,
      });
      if (result.requiresRestart) {
        setPendingRestart(true);
        setToast(t("settings.backup.readyAfterRestart"));
      }
    } catch (e) {
      setToast(t("settings.backup.failed", { error: String(e).replace(/^Error:\s*/, "") }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="settings-row">
      <div className="settings-row__label">
        <HardDrive size={16} />
        <span>{t("settings.backup.title")}</span>
      </div>
      <div className="settings-row__control" style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
        <div className="settings-actions">
          <button className="settings-btn" onClick={handleBackup} disabled={busy !== null}>
            {busy === "backup" ? t("settings.backup.backingUp") : t("settings.backup.create")}
          </button>
          <button className="settings-btn settings-btn--danger" onClick={handleRestore} disabled={busy !== null || !lastBackup}>
            {busy === "restore" ? t("settings.backup.restoring") : t("settings.backup.restoreThis")}
          </button>
        </div>
        {lastBackup ? (
          <code title={lastBackup} style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis" }}>
            {lastBackup}
          </code>
        ) : (
          <span className="settings-hint">{t("settings.backup.hint", { home: piHome })}</span>
        )}
        {pendingRestart ? <span className="settings-hint">{t("settings.backup.readyAfterRestart")}</span> : null}
      </div>
    </div>
  );
}

export function GeneralSettingsPanel() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const handleReload = async (kind: "mcp_all" | "skills" | "models") => {
    setBusy(true);
    try {
      await internalReload(kind);
      setMsg(`Triggered hot-reload for ${kind}`);
    } catch (e) {
      setMsg(`Failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionShell
      title="System Settings"
      desc="Hot-reload system configurations without restarting the entire application."
    >
      <div className="settings-actions">
        <button className="settings-btn" onClick={() => handleReload("mcp_all")} disabled={busy}>
          <RefreshCw size={14} /> Reload MCP
        </button>
        <button className="settings-btn" onClick={() => handleReload("skills")} disabled={busy}>
          <RefreshCw size={14} /> Reload Skills
        </button>
        <button className="settings-btn" onClick={() => handleReload("models")} disabled={busy}>
          <RefreshCw size={14} /> Reload Models
        </button>
      </div>
      {msg && <p className="settings-msg">{msg}</p>}
    </SectionShell>
  );
}

export function AccountSettingsPanel() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [casdoor, setCasdoor] = useState<CasdoorSessionView | null>(null);
  const [casdoorSummary, setCasdoorSummary] = useState<CasdoorWorkbenchSummary | null>(null);
  const [loginCapabilities, setLoginCapabilities] = useState<CasdoorLoginCapabilities | null>(null);
  const [credits, setCredits] = useState<CasdoorCreditAccount | null>(null);
  const [creditLedger, setCreditLedger] = useState<CasdoorCreditLedgerEntry[]>([]);
  const [aiCapabilities, setAiCapabilities] = useState<CasdoorAiCapabilities | { configured: false } | null>(null);
  const [commercialCatalog, setCommercialCatalog] = useState<CasdoorCommercialModelCatalog | { configured: false } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"default" | "sms" | "wechat" | "refresh" | "logout" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showCasdoorConfig, setShowCasdoorConfig] = useState(false);
  const [casdoorDraft, setCasdoorDraft] = useState({ issuer: "", clientId: "", redirectUri: "", smsProviderHint: "", wechatProviderHint: "" });

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [a, c, summary, capabilities] = await Promise.all([
        piAuthStatus().catch(() => null),
        casdoorStatus().catch(() => null),
        casdoorWorkbenchSummary().catch(() => null),
        casdoorLoginCapabilities().catch(() => null),
      ]);
      setAuth(a);
      setCasdoor(c);
      setCasdoorSummary(summary);
      setLoginCapabilities(capabilities);
      if (c?.status === "signed_in" && c.tenantContext.activeTenantId) {
        const [account, ledger, capabilities, catalog] = await Promise.all([casdoorGetCredits().catch(() => null), casdoorListCreditLedger(20).catch(() => []), casdoorGetAiCapabilities().catch(() => null), casdoorGetCommercialModelCatalog().catch(() => null)]);
        setCredits(account);
        setCreditLedger(ledger);
        setAiCapabilities(capabilities);
        setCommercialCatalog(catalog);
      } else {
        setCredits(null);
        setCreditLedger([]);
        setAiCapabilities(null);
        setCommercialCatalog(null);
      }
      if (c) setCasdoorDraft({ issuer: c.config.issuer, clientId: c.config.clientId === "configured" ? "" : c.config.clientId, redirectUri: c.config.redirectUri, smsProviderHint: c.config.smsProviderHint, wechatProviderHint: c.config.wechatProviderHint });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    if (casdoor?.status === "configuration_needed") setShowCasdoorConfig(true);
  }, [casdoor?.status]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let revocationUnlisten: (() => void) | undefined;
    void listen<CasdoorSessionView>("casdoor://auth", (event) => {
      if (!disposed) {
        setCasdoor(event.payload);
        void casdoorWorkbenchSummary().then(setCasdoorSummary).catch(() => undefined);
      }
    }).then((cleanup) => {
      if (disposed) cleanup();
      else unlisten = cleanup;
    });
    void listen<{ tenantId: string; subject: string; revoked: boolean; reason: string | null; at: string }>("casdoor://member-revocation", (event) => {
      if (disposed || !event.payload) return;
      if (event.payload.revoked) setMessage(localize("settings.casdoor.memberRevoked", "Access revoked for member {0} ({1})", event.payload.subject, event.payload.reason ?? localize("settings.casdoor.seeAudit", "see audit")));
      else setMessage(localize("settings.casdoor.memberRestored", "Access restored for member {0}", event.payload.subject));
      void reload();
    }).then((cleanup) => {
      if (disposed) cleanup();
      else revocationUnlisten = cleanup;
    });
    let webhookUnlisten: (() => void) | undefined;
    void listen<{ type: string; action: string; organization: string; impacted: string[]; at: string }>("casdoor://casdoor-webhook", (event) => {
      if (disposed || !event.payload) return;
      setMessage(localize("settings.casdoor.webhookImpact", "Casdoor webhook: {0}.{1} ({2}) impacted {3} items", event.payload.type, event.payload.action, event.payload.organization, event.payload.impacted.length));
      void reload();
    }).then((cleanup) => {
      if (disposed) cleanup();
      else webhookUnlisten = cleanup;
    });
    return () => {
      disposed = true;
      unlisten?.();
      revocationUnlisten?.();
      webhookUnlisten?.();
    };
  }, []);

  const [gatewayHealth, setGatewayHealth] = useState<CasdoorGatewayHealth | { configured: false } | null>(null);
  const [tenantHealth, setTenantHealth] = useState<CasdoorTenantHealth | { configured: false } | null>(null);
  const loadGatewayHealth = useCallback(async () => {
    setAdminError(null);
    try {
      const [gw, tn] = await Promise.all([casdoorGatewayHealth(), casdoorTenantHealth()]);
      setGatewayHealth(gw);
      setTenantHealth(tn);
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    }
  }, []);

  const login = useCallback(async (provider: "default" | "sms" | "wechat") => {
    setBusy(provider);
    setMessage(null);
    try {
      const result = await casdoorLogin(provider);
      if (!result.ok) setMessage(result.error);
      else setMessage(
        provider === "default"
          ? localize("settings.casdoor.openedEnterpriseLogin", "Opened Casdoor enterprise sign-in page")
          : provider === "sms"
            ? localize("settings.casdoor.openedSmsLogin", "Opened Casdoor SMS sign-in page")
            : localize("settings.casdoor.openedWechatLogin", "Opened Casdoor WeChat sign-in page"),
      );
      await reload();
    } catch (error) {
      setMessage(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setBusy(null);
    }
  }, [reload]);

  const logout = useCallback(async () => {
    setBusy("logout");
    setMessage(null);
    try {
      await casdoorLogout();
      await reload();
      setMessage(localize("settings.casdoor.signedOut", "Signed out of enterprise account"));
    } catch (error) {
      setMessage(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setBusy(null);
    }
  }, [reload]);

  const refresh = useCallback(async () => {
    setBusy("refresh");
    setMessage(null);
    try {
      await casdoorRefresh();
      await reload();
      setMessage(localize("settings.casdoor.sessionRefreshed", "Enterprise session refreshed"));
    } catch (error) {
      setMessage(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setBusy(null);
    }
  }, [reload]);

  const selectTenant = useCallback(async (tenantId: string) => {
    if (!tenantId || tenantId === casdoor?.tenantContext.activeTenantId) return;
    setBusy("refresh");
    setMessage(null);
    try {
      const next = await casdoorSelectTenant(tenantId);
      setCasdoor(next);
      setMessage(localize("settings.casdoor.switchedTenant", "Switched to tenant {0}", tenantId));
      await reload();
    } catch (error) {
      setMessage(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setBusy(null);
    }
  }, [casdoor?.tenantContext.activeTenantId, reload]);

  const openManagement = useCallback(async () => {
    try {
      await casdoorOpenManagement();
    } catch (error) {
      setMessage(String(error).replace(/^Error:\s*/, ""));
    }
  }, []);

  const [admin, setAdmin] = useState<{
    organizations: CasdoorOrganizationSummary[];
    users: CasdoorUserSummary[];
    roles: CasdoorRoleSummary[];
    permissions: CasdoorPermissionSummary[];
    groups: CasdoorGroupSummary[];
    rules: CasdoorRuleSummary[];
  } | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminAction, setAdminAction] = useState<string | null>(null);
  const [audit, setAudit] = useState<CasdoorAuditEvent[] | null>(null);
  const [tenantPolicy, setTenantPolicy] = useState<CasdoorTenantPolicy | null>(null);
  const [tenantPolicyDraft, setTenantPolicyDraft] = useState({ status: "active" as CasdoorTenantPolicy["status"], maxResources: "10000", modelAllowlist: "", mcpAllowlist: "", killSwitch: false, maxTokensPerDay: "", newApiGroup: "" });
  const [tenantAudit, setTenantAudit] = useState<CasdoorAuditEvent[] | null>(null);
  const [memberRevocations, setMemberRevocations] = useState<CasdoorMemberRevocation[] | null>(null);
  const [memberRevocationDraft, setMemberRevocationDraft] = useState({ subject: "", reason: "" });
  const [userDraft, setUserDraft] = useState({ name: "", displayName: "", email: "", phone: "" });
  const [inviteDraft, setInviteDraft] = useState({ email: "", role: "", group: "", hoursValid: "72" });
  const [inviteResult, setInviteResult] = useState<{ link?: string; token?: string; expiresAt?: string; email: string } | null>(null);
  const [accountLinking, setAccountLinking] = useState<{ rows: { type?: string; provider?: string; identifier?: string; displayName?: string; linkedAt?: string; enabled?: boolean }[]; owner: string; name: string } | null>(null);
  const [accountLinkingLoading, setAccountLinkingLoading] = useState(false);
  const [accountLinkingError, setAccountLinkingError] = useState<string | null>(null);
  const [accountLinkingAction, setAccountLinkingAction] = useState<string | null>(null);
  const [orgBranding, setOrgBranding] = useState<{ owner: string; name: string; displayName?: string; logo?: string; websiteUrl?: string; favicon?: string } | null>(null);
  const [orgBrandingLoading, setOrgBrandingLoading] = useState(false);
  const [sessions, setSessions] = useState<{ rows: { sessionId?: string; application?: string; deviceName?: string; ip?: string; createdAt?: string; expiresAt?: string; isOnline?: boolean }[]; owner: string; name: string } | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionAction, setSessionAction] = useState<string | null>(null);
  const [bulkSessionLoading, setBulkSessionLoading] = useState(false);
  const [securityCenterLoading, setSecurityCenterLoading] = useState(false);
  const [introspectInput, setIntrospectInput] = useState("");
  const [introspectResult, setIntrospectResult] = useState<{ active: boolean; sub?: string; username?: string; clientId?: string; scope?: string; exp?: number; iat?: number; tokenType?: string } | null>(null);
  const [introspectLoading, setIntrospectLoading] = useState(false);
  const [webhookSubscriptions, setWebhookSubscriptions] = useState<{ eventTypes: CasdoorWebhookEventType[]; source: "default-all" | "explicit" } | null>(null);
  const [webhookSubscriptionsLoading, setWebhookSubscriptionsLoading] = useState(false);
  const [webhookSubscriptionsSaving, setWebhookSubscriptionsSaving] = useState(false);
  const [roleDraft, setRoleDraft] = useState({ name: "", displayName: "", users: "", groups: "", roles: "", isEnabled: true });
  const [permissionDraft, setPermissionDraft] = useState({ name: "", displayName: "", users: "", groups: "", roles: "", model: "", resourceType: "", resources: "", actions: "read", effect: "allow", isEnabled: true });
  const [organizationDraft, setOrganizationDraft] = useState({ name: "", displayName: "", websiteUrl: "", disableSignin: false });
  const [groupDraft, setGroupDraft] = useState({ name: "", displayName: "", users: "", manager: "", contactEmail: "", type: "", parentId: "", isEnabled: true });
  const [ruleDraft, setRuleDraft] = useState({ name: "", type: "IP", action: "Deny", value: "", statusCode: "", reason: "" });
  const [ruleSimDraft, setRuleSimDraft] = useState({ subject: "", object: "", action: "read" });
  const [ruleSimResult, setRuleSimResult] = useState<{ allowed: boolean; ranAt: string; request: { subject: string; object: string; action: string } } | null>(null);
  const [ruleSimRunning, setRuleSimRunning] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const listValues = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);
  const editKey = (kind: string, owner: string, name: string) => `${kind}:${owner}/${name}`;

  const loadAdminOverview = useCallback(async () => {
    setAdminLoading(true);
    setAdminError(null);
    try {
      const [organizations, users, roles, permissions, groups, rules] = await Promise.all([
        casdoorListOrganizations(),
        casdoorListUsers(),
        casdoorListRoles(),
        casdoorListPermissions(),
        casdoorListGroups(),
        casdoorListRules(),
      ]);
      setAdmin({ organizations, users, roles, permissions, groups, rules });
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async () => {
    setAdminError(null);
    try {
      setAudit(await casdoorListAudit());
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    }
  }, []);

  const loadTenantPolicy = useCallback(async () => {
    try {
      const policy = await casdoorGetTenantPolicy();
      setTenantPolicy(policy);
      setTenantPolicyDraft({ status: policy.status, maxResources: String(policy.maxResources), modelAllowlist: policy.modelAllowlist?.join(", ") ?? "", mcpAllowlist: policy.mcpAllowlist?.join(", ") ?? "", killSwitch: policy.killSwitch === true, maxTokensPerDay: policy.maxTokensPerDay === undefined ? "" : String(policy.maxTokensPerDay), newApiGroup: policy.newApiGroup ?? "" });
    } catch (error) {
      setTenantPolicy(null);
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    }
  }, []);

  const saveTenantPolicy = useCallback(async () => {
    const maxResources = Number(tenantPolicyDraft.maxResources);
    if (!Number.isInteger(maxResources) || maxResources < 1) {
      setAdminError(localize("settings.casdoor.maxResourcesPositiveInt", "Tenant resource quota must be a positive integer"));
      return;
    }
    setAdminAction("tenant-policy");
    setAdminError(null);
    try {
      const modelAllowlist = tenantPolicyDraft.modelAllowlist.split(",").map((item) => item.trim()).filter(Boolean);
      const mcpAllowlist = tenantPolicyDraft.mcpAllowlist.split(",").map((item) => item.trim()).filter(Boolean);
      const maxTokensPerDay = tenantPolicyDraft.maxTokensPerDay.trim() === "" ? undefined : Number(tenantPolicyDraft.maxTokensPerDay);
      if (maxTokensPerDay !== undefined && (!Number.isInteger(maxTokensPerDay) || maxTokensPerDay < 0)) {
        setAdminError(localize("settings.casdoor.maxTokensNonNegativeInt", "Daily token quota must be a non-negative integer"));
        return;
      }
      const newApiGroup = tenantPolicyDraft.newApiGroup.trim();
      if (newApiGroup && !/^[a-zA-Z0-9_.:-]{1,120}$/.test(newApiGroup)) {
        setAdminError(localize("settings.casdoor.invalidApiGroup", "New API Group may only contain letters, digits, underscores, dots, colons, and hyphens"));
        return;
      }
      const policy = await casdoorUpdateTenantPolicy({ expectedVersion: tenantPolicy?.version, status: tenantPolicyDraft.status, maxResources, modelAllowlist, mcpAllowlist, killSwitch: tenantPolicyDraft.killSwitch, ...(maxTokensPerDay === undefined ? {} : { maxTokensPerDay }), ...(newApiGroup ? { newApiGroup } : { newApiGroup: "" }) });
      setTenantPolicy(policy);
      setTenantPolicyDraft({ status: policy.status, maxResources: String(policy.maxResources), modelAllowlist: policy.modelAllowlist?.join(", ") ?? "", mcpAllowlist: policy.mcpAllowlist?.join(", ") ?? "", killSwitch: policy.killSwitch === true, maxTokensPerDay: policy.maxTokensPerDay === undefined ? "" : String(policy.maxTokensPerDay), newApiGroup: policy.newApiGroup ?? "" });
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [tenantPolicy, tenantPolicyDraft]);

  const loadTenantAudit = useCallback(async () => {
    setAdminError(null);
    try {
      setTenantAudit(await casdoorListTenantAudit(50));
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    }
  }, []);

  const adminOwner = casdoor?.tenantContext.activeTenantId ?? casdoor?.identity?.owner ?? casdoor?.identity?.organization ?? "built-in";
  const organizationOwner = admin?.organizations[0]?.owner ?? "admin";
  const canTenantGovern = Boolean(casdoor?.identity?.isAdmin || casdoor?.tenantContext.membership?.isTenantAdmin || casdoor?.tenantContext.membership?.tenantPermissions.some((permission) => ["tenant.policy.read", "tenant.policy.write", "tenant.audit.read", "tenant.settings.read", "tenant.settings.write"].includes(permission)));
  const canTenantLifecycle = Boolean(casdoor?.identity?.isAdmin || casdoor?.tenantContext.membership?.tenantPermissions.includes("tenant.lifecycle.write"));
  const canManageUsers = Boolean(casdoor?.identity?.isAdmin || casdoor?.tenantContext.membership?.isTenantAdmin || casdoor?.tenantContext.membership?.tenantPermissions.some((permission) => ["tenant.users.read", "tenant.users.write"].includes(permission)));

  const deliverTestWebhook = useCallback(async () => {
    setAdminError(null);
    try {
      const event: CasdoorWebhookEvent = { type: "user", action: "update", organization: adminOwner, user: "test-user" };
      await casdoorDeliverWebhook(event);
      await reload();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    }
  }, [adminOwner, reload]);

  const loadMemberRevocations = useCallback(async () => {
    setAdminError(null);
    try {
      const list = await casdoorListMemberRevocations();
      setMemberRevocations(list);
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
      setMemberRevocations(null);
    }
  }, []);

  const toggleUser = useCallback(async (user: CasdoorUserSummary) => {
    setAdminAction(`user:${user.name}`);
    setAdminError(null);
    try {
      const revoked = !user.isForbidden;
      const subject = `${user.owner}/${user.name}`;
      let revocation: Awaited<ReturnType<typeof casdoorSetMemberRevocation>> | null = null;
      if (user.owner === casdoor?.tenantContext.activeTenantId) {
        revocation = await casdoorSetMemberRevocation(subject, revoked, user.isForbidden ? "Casdoor account restored" : "Disabled via Casdoor console");
      }
      try {
        await casdoorUpdateUser({ owner: user.owner, name: user.name, isForbidden: revoked });
      } catch (error) {
        if (revocation?.configured) await casdoorSetMemberRevocation(subject, !revoked, "Rollback Casdoor member update");
        throw error;
      }
      await loadAdminOverview();
      if (memberRevocations) await loadMemberRevocations();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [casdoor?.tenantContext.activeTenantId, loadAdminOverview, loadMemberRevocations, memberRevocations]);

  const revokeMember = useCallback(async (subject: string, reason: string) => {
    setAdminAction(`member-revoke:${subject}`);
    setAdminError(null);
    try {
      await casdoorSetMemberRevocation(subject, true, reason.trim() || "Revoked via Casdoor console");
      await loadMemberRevocations();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadMemberRevocations]);

  const restoreMember = useCallback(async (subject: string) => {
    setAdminAction(`member-restore:${subject}`);
    setAdminError(null);
    try {
      await casdoorSetMemberRevocation(subject, false);
      await loadMemberRevocations();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadMemberRevocations]);

  const editUser = useCallback((user: CasdoorUserSummary) => {
    setEditing(editKey("user", user.owner, user.name));
    setUserDraft({ name: user.name, displayName: user.displayName ?? "", email: user.email ?? "", phone: user.phone ?? "" });
  }, []);

  const saveUser = useCallback(async (user: CasdoorUserSummary) => {
    setAdminAction(`user-save:${user.name}`);
    setAdminError(null);
    try {
      await casdoorUpdateUser({ owner: user.owner, name: user.name, displayName: userDraft.displayName.trim() || undefined, email: userDraft.email.trim() || undefined, phone: userDraft.phone.trim() || undefined, groups: user.groups ?? [] });
      setEditing(null);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview, userDraft]);

  const createUser = useCallback(async () => {
    if (!userDraft.name.trim()) return setAdminError(localize("settings.casdoor.usernameRequired", "Username is required"));
    if (!userDraft.displayName.trim() && !userDraft.email.trim() && !userDraft.phone.trim()) return setAdminError(localize("settings.casdoor.userContactRequired", "New users require at least a display name, email, or phone number"));
    setAdminAction("user-add");
    setAdminError(null);
    try {
      await casdoorAddUser({
        owner: adminOwner,
        name: userDraft.name.trim(),
        displayName: userDraft.displayName.trim() || undefined,
        email: userDraft.email.trim() || undefined,
        phone: userDraft.phone.trim() || undefined,
      });
      setUserDraft({ name: "", displayName: "", email: "", phone: "" });
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [adminOwner, loadAdminOverview, userDraft]);

  const deleteUser = useCallback(async (user: CasdoorUserSummary) => {
    if (user.owner === "built-in" && user.name === "admin") return setAdminError(localize("settings.casdoor.cannotDeleteBuiltinAdmin", "Cannot delete built-in Casdoor administrator"));
    if (!await confirm(localize("settings.casdoor.confirmDeleteUser", "Delete user {0}/{1}?", user.owner, user.name), { tone: "danger" })) return;
    setAdminAction(`user-delete:${user.name}`);
    setAdminError(null);
    try {
      await casdoorDeleteUser(user.owner, user.name);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview]);

  const inviteUser = useCallback(async () => {
    if (!canManageUsers) return setAdminError(localize("settings.casdoor.noUsersWritePerm", "Current tenant lacks users.write permission"));
    const email = inviteDraft.email.trim();
    if (!email) return setAdminError(localize("settings.casdoor.inviteEmailRequired", "Invite email is required"));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setAdminError(localize("settings.casdoor.inviteEmailInvalid", "Invite email format is invalid"));
    const owner = adminOwner.trim();
    if (!owner) return setAdminError(localize("settings.casdoor.noInvitableOrg", "Current tenant has no invitable Casdoor organization"));
    setAdminAction("user-invite");
    setAdminError(null);
    setInviteResult(null);
    try {
      const hours = Number.parseInt(inviteDraft.hoursValid, 10);
      const result = await casdoorInviteUser({
        owner,
        email,
        role: inviteDraft.role.trim() || undefined,
        group: inviteDraft.group.trim() || undefined,
        hoursValid: Number.isFinite(hours) && hours > 0 ? hours : undefined,
      });
      setInviteResult({ email, link: result.link, token: result.token, expiresAt: result.expiresAt });
      setInviteDraft({ email: "", role: inviteDraft.role, group: inviteDraft.group, hoursValid: inviteDraft.hoursValid });
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [adminOwner, canManageUsers, inviteDraft, loadAdminOverview]);

  const loadAccountLinking = useCallback(async () => {
    const owner = adminOwner.trim();
    const userName = casdoorSummary?.identity?.subject.split("/").pop() ?? casdoor?.identity?.subject.split("/").pop() ?? "";
    if (!owner || !userName) {
      setAccountLinking(null);
      return;
    }
    setAccountLinkingLoading(true);
    setAccountLinkingError(null);
    try {
      const rows = await casdoorListAccountLinking(owner, userName);
      setAccountLinking({ rows, owner, name: userName });
    } catch (error) {
      setAccountLinkingError(String(error).replace(/^Error:\s*/, ""));
      setAccountLinking(null);
    } finally {
      setAccountLinkingLoading(false);
    }
  }, [adminOwner, casdoorSummary, casdoor?.identity?.subject]);

  const unlinkAccount = useCallback(async (option: { type?: string; identifier?: string }) => {
    if (!canManageUsers) return setAdminError(localize("settings.casdoor.noUsersWritePerm", "Current tenant lacks users.write permission"));
    if (!accountLinking) return;
    const type = option.type?.trim() ?? "";
    const identifier = option.identifier?.trim() ?? "";
    if (!type || !identifier) return setAdminError(localize("settings.casdoor.unlinkMissingFields", "Unlink request is missing type or identifier"));
    if (!await confirm(localize("settings.casdoor.confirmUnlink", "Unlink {0} credential {1}?", type, identifier), { tone: "danger" })) return;
    setAccountLinkingAction(`${type}:${identifier}`);
    setAdminError(null);
    try {
      await casdoorUnlinkAccount({ owner: accountLinking.owner, name: accountLinking.name, type, identifier });
      await loadAccountLinking();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAccountLinkingAction(null);
    }
  }, [accountLinking, canManageUsers, loadAccountLinking]);

  const loadOrgBranding = useCallback(async () => {
    const owner = adminOwner.trim();
    if (!owner) return;
    setOrgBrandingLoading(true);
    try {
      const branding = await casdoorGetOrganization(owner, owner);
      setOrgBranding({ owner, name: branding.name, displayName: branding.displayName, logo: branding.logo, websiteUrl: branding.websiteUrl, favicon: branding.favicon });
    } catch (error) {
      setOrgBranding(null);
      void error;
    } finally {
      setOrgBrandingLoading(false);
    }
  }, [adminOwner]);
  const loadSessions = useCallback(async () => {
    const owner = adminOwner.trim();
    const userName = casdoorSummary?.identity?.subject.split("/").pop() ?? casdoor?.identity?.subject.split("/").pop() ?? "";
    if (!owner || !userName) {
      setSessions(null);
      return;
    }
    setSessionsLoading(true);
    setAdminError(null);
    try {
      const rows = await casdoorListUserSessions(owner, userName);
      setSessions({ rows, owner, name: userName });
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
      setSessions(null);
    } finally {
      setSessionsLoading(false);
    }
  }, [adminOwner, casdoorSummary, casdoor?.identity?.subject]);

  const revokeSession = useCallback(async (sessionId: string | undefined) => {
    if (!sessionId) return;
    if (!canManageUsers) return setAdminError(localize("settings.casdoor.noUsersWritePerm", "Current tenant lacks users.write permission"));
    if (!sessions) return;
    if (!await confirm(localize("settings.casdoor.confirmRevokeSession", "Force sign-out session {0}?", sessionId), { tone: "danger" })) return;
    setSessionAction(sessionId);
    setAdminError(null);
    try {
      await casdoorDeleteSession({ owner: sessions.owner, name: sessions.name, sessionId });
      await loadSessions();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setSessionAction(null);
    }
  }, [sessions, canManageUsers, loadSessions]);

  const revokeAllSessions = useCallback(async () => {
    if (!canManageUsers || !sessions) return;
    if (!await confirm(localize("settings.casdoor.confirmRevokeAllSessions", "Revoke all Casdoor sessions for the current user?"), { tone: "danger", description: localize("settings.casdoor.confirmRevokeAllDesc", "This may also sign out the current device and require re-authentication.") })) return;
    setBulkSessionLoading(true);
    setAdminError(null);
    try {
      const result = await casdoorDeleteAllSessions(sessions.owner, sessions.name);
      await loadSessions();
      if (result.failed > 0) setAdminError(localize("settings.casdoor.bulkRevokePartial", "Bulk sign-out finished: {0} succeeded, {1} failed.", result.revoked, result.failed));
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setBulkSessionLoading(false);
    }
  }, [sessions, canManageUsers, loadSessions]);

  const introspectToken = useCallback(async () => {
    const token = introspectInput.trim();
    if (!token) return setAdminError(localize("settings.casdoor.introspectTokenRequired", "Paste an access_token or refresh_token for introspection"));
    if (!canManageUsers) return setAdminError(localize("settings.casdoor.noUsersReadPerm", "Current tenant lacks users.read permission"));
    setIntrospectLoading(true);
    setAdminError(null);
    try {
      const result = await casdoorIntrospectToken({ token, tokenTypeHint: "access_token" });
      setIntrospectResult(result);
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
      setIntrospectResult(null);
    } finally {
      setIntrospectLoading(false);
    }
  }, [introspectInput, canManageUsers]);

  const loadWebhookSubscriptions = useCallback(async () => {
    const tenantId = adminOwner.trim();
    if (!tenantId) return;
    setWebhookSubscriptionsLoading(true);
    setAdminError(null);
    try {
      const result = await casdoorListWebhookSubscriptions(tenantId);
      setWebhookSubscriptions({ eventTypes: result.eventTypes, source: result.source });
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
      setWebhookSubscriptions(null);
    } finally {
      setWebhookSubscriptionsLoading(false);
    }
  }, [adminOwner]);

  const toggleWebhookSubscription = useCallback(async (eventType: CasdoorWebhookEventType) => {
    const tenantId = adminOwner.trim();
    if (!tenantId || !webhookSubscriptions) return;
    const eventTypes = webhookSubscriptions.eventTypes.includes(eventType)
      ? webhookSubscriptions.eventTypes.filter((value) => value !== eventType)
      : [...webhookSubscriptions.eventTypes, eventType];
    setWebhookSubscriptionsSaving(true);
    setAdminError(null);
    try {
      const result = await casdoorUpdateWebhookSubscriptions({ tenantId, eventTypes });
      setWebhookSubscriptions({ eventTypes: result.eventTypes, source: result.source });
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setWebhookSubscriptionsSaving(false);
    }
  }, [adminOwner, webhookSubscriptions]);

  const loadSecurityCenter = useCallback(async () => {
    setSecurityCenterLoading(true);
    setAdminError(null);
    try {
      await Promise.all([loadAccountLinking(), loadSessions(), loadWebhookSubscriptions()]);
    } finally {
      setSecurityCenterLoading(false);
    }
  }, [loadAccountLinking, loadSessions, loadWebhookSubscriptions]);

  const simulateRule = useCallback(async () => {
    const subject = ruleSimDraft.subject.trim();
    const object = ruleSimDraft.object.trim();
    const action = ruleSimDraft.action.trim();
    if (!subject) return setAdminError(localize("settings.casdoor.simSubjectRequired", "Simulator: subject is required (e.g. built-in/alice)"));
    if (!object) return setAdminError(localize("settings.casdoor.simObjectRequired", "Simulator: object is required (e.g. project:readme)"));
    if (!action) return setAdminError(localize("settings.casdoor.simActionRequired", "Simulator: action is required (read / write / delete)"));
    setRuleSimRunning(true);
    setAdminError(null);
    try {
      const allowed = await casdoorAuthorizeResource({ resource: object, resourceId: object, action });
      setRuleSimResult({ allowed, ranAt: new Date().toISOString(), request: { subject, object, action } });
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setRuleSimRunning(false);
    }
  }, [ruleSimDraft]);

  const createRole = useCallback(async () => {
    if (!roleDraft.name.trim()) return setAdminError(localize("settings.casdoor.roleNameRequired", "Role name is required"));
    setAdminAction("role");
    setAdminError(null);
    try {
      await casdoorAddRole({
        owner: adminOwner,
        name: roleDraft.name.trim(),
        displayName: roleDraft.displayName.trim() || roleDraft.name.trim(),
        users: roleDraft.users.split(",").map((value) => value.trim()).filter(Boolean),
        isEnabled: roleDraft.isEnabled,
      });
      setRoleDraft({ name: "", displayName: "", users: "", groups: "", roles: "", isEnabled: true });
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [adminOwner, loadAdminOverview, roleDraft]);

  const editRole = useCallback((role: CasdoorRoleSummary) => {
    setEditing(editKey("role", role.owner, role.name));
    setRoleDraft({ name: role.name, displayName: role.displayName ?? "", users: (role.users ?? role.subUsers ?? []).join(", "), groups: (role.groups ?? []).join(", "), roles: (role.roles ?? role.subRoles ?? []).join(", "), isEnabled: role.isEnabled !== false });
  }, []);

  const saveRole = useCallback(async (role: CasdoorRoleSummary) => {
    setAdminAction(`role-save:${role.name}`);
    setAdminError(null);
    try {
      await casdoorUpdateRole({ owner: role.owner, name: role.name, displayName: roleDraft.displayName.trim() || role.name, users: listValues(roleDraft.users), groups: listValues(roleDraft.groups), roles: listValues(roleDraft.roles), isEnabled: roleDraft.isEnabled });
      setEditing(null);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview, roleDraft]);

  const createPermission = useCallback(async () => {
    if (!permissionDraft.name.trim()) return setAdminError(localize("settings.casdoor.permissionNameRequired", "Permission name is required"));
    setAdminAction("permission");
    setAdminError(null);
    try {
      await casdoorAddPermission({
        owner: adminOwner,
        name: permissionDraft.name.trim(),
        displayName: permissionDraft.displayName.trim() || permissionDraft.name.trim(),
        roles: permissionDraft.roles.split(",").map((value) => value.trim()).filter(Boolean),
        resources: permissionDraft.resources.split(",").map((value) => value.trim()).filter(Boolean),
        actions: permissionDraft.actions.split(",").map((value) => value.trim()).filter(Boolean),
        effect: permissionDraft.effect,
        isEnabled: permissionDraft.isEnabled,
      });
      setPermissionDraft({ name: "", displayName: "", users: "", groups: "", roles: "", model: "", resourceType: "", resources: "", actions: "read", effect: "allow", isEnabled: true });
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [adminOwner, loadAdminOverview, permissionDraft]);

  const editPermission = useCallback((permission: CasdoorPermissionSummary) => {
    setEditing(editKey("permission", permission.owner, permission.name));
    setPermissionDraft({ name: permission.name, displayName: permission.displayName ?? "", users: (permission.users ?? []).join(", "), groups: (permission.groups ?? []).join(", "), roles: (permission.roles ?? []).join(", "), model: permission.model ?? "", resourceType: permission.resourceType ?? "", resources: (permission.resources ?? []).join(", "), actions: (permission.actions ?? []).join(", "), effect: permission.effect ?? "allow", isEnabled: permission.isEnabled !== false });
  }, []);

  const savePermission = useCallback(async (permission: CasdoorPermissionSummary) => {
    setAdminAction(`permission-save:${permission.name}`);
    setAdminError(null);
    try {
      await casdoorUpdatePermission({ owner: permission.owner, name: permission.name, displayName: permissionDraft.displayName.trim() || permission.name, users: listValues(permissionDraft.users), groups: listValues(permissionDraft.groups), roles: listValues(permissionDraft.roles), model: permissionDraft.model.trim() || undefined, resourceType: permissionDraft.resourceType.trim() || undefined, resources: listValues(permissionDraft.resources), actions: listValues(permissionDraft.actions), effect: permissionDraft.effect, isEnabled: permissionDraft.isEnabled });
      setEditing(null);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview, permissionDraft]);

  const deleteRole = useCallback(async (role: CasdoorRoleSummary) => {
    if (!await confirm(localize("settings.casdoor.confirmDeleteRole", "Delete role {0}/{1}?", role.owner, role.name), { tone: "danger" })) return;
    setAdminAction(`delete-role:${role.name}`);
    setAdminError(null);
    try {
      await casdoorDeleteRole(role.owner, role.name);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview]);

  const deletePermission = useCallback(async (permission: CasdoorPermissionSummary) => {
    if (!await confirm(localize("settings.casdoor.confirmDeletePermission", "Delete permission {0}/{1}?", permission.owner, permission.name), { tone: "danger" })) return;
    setAdminAction(`delete-permission:${permission.name}`);
    setAdminError(null);
    try {
      await casdoorDeletePermission(permission.owner, permission.name);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview]);

  const createOrganization = useCallback(async () => {
    if (!organizationDraft.name.trim()) return setAdminError(localize("settings.casdoor.orgNameRequired", "Organization name is required"));
    setAdminAction("organization");
    setAdminError(null);
    try {
      await casdoorAddOrganization({ owner: organizationOwner, name: organizationDraft.name.trim(), displayName: organizationDraft.displayName.trim() || organizationDraft.name.trim(), websiteUrl: organizationDraft.websiteUrl.trim() || undefined });
      setOrganizationDraft({ name: "", displayName: "", websiteUrl: "", disableSignin: false });
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview, organizationDraft, organizationOwner]);

  const editOrganization = useCallback((organization: CasdoorOrganizationSummary) => {
    setEditing(editKey("organization", organization.owner, organization.name));
    setOrganizationDraft({ name: organization.name, displayName: organization.displayName ?? "", websiteUrl: organization.websiteUrl ?? "", disableSignin: organization.disableSignin === true });
  }, []);

  const saveOrganization = useCallback(async (organization: CasdoorOrganizationSummary) => {
    setAdminAction(`organization-save:${organization.name}`);
    setAdminError(null);
    try {
      await casdoorUpdateOrganization({ owner: organization.owner, name: organization.name, displayName: organizationDraft.displayName.trim() || organization.name, websiteUrl: organizationDraft.websiteUrl.trim() || undefined, disableSignin: organizationDraft.disableSignin });
      setEditing(null);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview, organizationDraft]);

  const deleteOrganization = useCallback(async (organization: CasdoorOrganizationSummary) => {
    if (!await confirm(localize("settings.casdoor.confirmDeleteOrg", "Delete organization {0}/{1}?", organization.owner, organization.name), { tone: "danger" })) return;
    setAdminAction(`delete-organization:${organization.name}`);
    setAdminError(null);
    try {
      await casdoorDeleteOrganization(organization.owner, organization.name);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview]);

  const createGroup = useCallback(async () => {
    if (!groupDraft.name.trim()) return setAdminError(localize("settings.casdoor.groupNameRequired", "Group name is required"));
    setAdminAction("group");
    setAdminError(null);
    try {
      await casdoorAddGroup({ owner: adminOwner, name: groupDraft.name.trim(), displayName: groupDraft.displayName.trim() || groupDraft.name.trim(), users: groupDraft.users.split(",").map((value) => value.trim()).filter(Boolean), isEnabled: true });
      setGroupDraft({ name: "", displayName: "", users: "", manager: "", contactEmail: "", type: "", parentId: "", isEnabled: true });
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [adminOwner, groupDraft, loadAdminOverview]);

  const editGroup = useCallback((group: CasdoorGroupSummary) => {
    setEditing(editKey("group", group.owner, group.name));
    setGroupDraft({ name: group.name, displayName: group.displayName ?? "", users: (group.users ?? []).join(", "), manager: "", contactEmail: "", type: "", parentId: group.parent ?? "", isEnabled: group.isEnabled !== false });
  }, []);

  const saveGroup = useCallback(async (group: CasdoorGroupSummary) => {
    setAdminAction(`group-save:${group.name}`);
    setAdminError(null);
    try {
      await casdoorUpdateGroup({ owner: group.owner, name: group.name, displayName: groupDraft.displayName.trim() || group.name, users: listValues(groupDraft.users), manager: groupDraft.manager.trim() || undefined, contactEmail: groupDraft.contactEmail.trim() || undefined, type: groupDraft.type.trim() || undefined, parentId: groupDraft.parentId.trim() || undefined, isEnabled: groupDraft.isEnabled });
      setEditing(null);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [groupDraft, loadAdminOverview]);

  const deleteGroup = useCallback(async (group: CasdoorGroupSummary) => {
    if (!await confirm(localize("settings.casdoor.confirmDeleteGroup", "Delete group {0}/{1}?", group.owner, group.name), { tone: "danger" })) return;
    setAdminAction(`delete-group:${group.name}`);
    setAdminError(null);
    try {
      await casdoorDeleteGroup(group.owner, group.name);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview]);

  const createRule = useCallback(async () => {
    if (!ruleDraft.name.trim() || !ruleDraft.value.trim()) return setAdminError(localize("settings.casdoor.ruleNameExprRequired", "Rule name and expression are required"));
    setAdminAction("rule");
    setAdminError(null);
    try {
      await casdoorAddRule({ owner: adminOwner, name: ruleDraft.name.trim(), type: ruleDraft.type, action: ruleDraft.action, expressions: [{ value: ruleDraft.value.trim() }], statusCode: ruleDraft.statusCode ? Number(ruleDraft.statusCode) : undefined, reason: ruleDraft.reason.trim() || undefined });
      setRuleDraft({ name: "", type: "IP", action: "Deny", value: "", statusCode: "", reason: "" });
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [adminOwner, loadAdminOverview, ruleDraft]);

  const editRule = useCallback((rule: CasdoorRuleSummary) => {
    setEditing(editKey("rule", rule.owner, rule.name));
    setRuleDraft({ name: rule.name, type: rule.type ?? "IP", action: rule.action ?? "Deny", value: rule.expressions ?? "", statusCode: rule.statusCode ? String(rule.statusCode) : "", reason: rule.reason ?? "" });
  }, []);

  const saveRule = useCallback(async (rule: CasdoorRuleSummary) => {
    setAdminAction(`rule-save:${rule.name}`);
    setAdminError(null);
    try {
      await casdoorUpdateRule({ owner: rule.owner, name: rule.name, type: ruleDraft.type, action: ruleDraft.action, expressions: [{ value: ruleDraft.value.trim() }], statusCode: ruleDraft.statusCode ? Number(ruleDraft.statusCode) : undefined, reason: ruleDraft.reason.trim() || undefined });
      setEditing(null);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview, ruleDraft]);

  const deleteRule = useCallback(async (rule: CasdoorRuleSummary) => {
    if (!await confirm(localize("settings.casdoor.confirmDeleteRule", "Delete rule {0}/{1}?", rule.owner, rule.name), { tone: "danger" })) return;
    setAdminAction(`delete-rule:${rule.name}`);
    setAdminError(null);
    try {
      await casdoorDeleteRule(rule.owner, rule.name);
      await loadAdminOverview();
    } catch (error) {
      setAdminError(String(error).replace(/^Error:\s*/, ""));
    } finally {
      setAdminAction(null);
    }
  }, [loadAdminOverview]);

  const saveCasdoorConfig = useCallback(async () => {
    setMessage(null);
    try {
      const { clientId, ...configPatch } = casdoorDraft;
      await casdoorSaveConfig(clientId.trim() ? { ...configPatch, clientId: clientId.trim() } : configPatch);
      await reload();
      setShowCasdoorConfig(false);
      setMessage(localize("settings.casdoor.configSaved", "Casdoor configuration saved"));
    } catch (error) {
      setMessage(String(error).replace(/^Error:\s*/, ""));
    }
  }, [casdoorDraft, reload]);

  return (
    <SectionShell
      title="Account & Identity"
      desc="Manage local BYOK authentication and enterprise identity."
    >
      {loading ? (
        <div className="settings-hint" role="status" aria-busy="true">
          <Skeleton count={5} height={24} />
        </div>
      ) : (
        <>
          {null}
          {auth && auth.providers.length > 0 && (
            <div className="settings-row">
              <div className="settings-row__label">
                <span>{localize("settings.account.byokModels", "BYOK Models")}</span>
              </div>
              <div className="settings-row__control">
                <code>{auth.providers.join(", ")}</code>
              </div>
            </div>
          )}

          <div className="account-section">
            <p className="settings-hint">
              {localize("settings.account.piManagedHint", "API keys are managed by the Pi provider. Add providers and configure Base URL and API Key in the Models tab.")}
            </p>
          </div>

          {!auth?.ready && (
            <p className="settings-hint">
              {localize("settings.account.notReadyHint", "Not ready. Configure a Pi provider and API key in the Models tab.")}
            </p>
          )}

          <div className="account-section">
            <h3>{localize("settings.casdoor.heading", "Casdoor Enterprise Sign-In")}</h3>
            {casdoorSummary?.status === "signed_in" && casdoorSummary.identity && casdoor ? (
              <>
                <div className="settings-row">
                  <div className="settings-row__label"><span>{casdoorSummary.identity.displayName ?? casdoorSummary.identity.subject}</span><span className="settings-row__hint">{casdoorSummary.identity.email ?? casdoorSummary.identity.phone ?? localize("settings.casdoor.signedIn", "Signed in")}</span></div>
                  <div className="settings-row__control"><code>{casdoor.provider ?? "Casdoor"}</code></div>
                </div>
                <p className="settings-hint">
                  {localize(
                    "settings.casdoor.orgAndRoles",
                    "Organizations: {0} · Roles: {1}",
                    casdoorSummary.identity.organizations.length ? casdoorSummary.identity.organizations.join(", ") : localize("settings.casdoor.undeclared", "Undeclared"),
                    casdoorSummary.identity.roles.length ? casdoorSummary.identity.roles.join(", ") : localize("settings.casdoor.none", "None"),
                  )}
                </p>
                <div className="settings-row">
                  <div className="settings-row__label"><span>{localize("settings.casdoor.currentTenant", "Current Tenant")}</span><span className="settings-row__hint">{localize("settings.casdoor.tenantIsolationHint", "Permissions and management actions are isolated by the active tenant")}</span></div>
                  <div className="settings-row__control">
                    <select value={casdoor.tenantContext.activeTenantId ?? ""} onChange={(event) => void selectTenant(event.target.value)} disabled={busy !== null || casdoor.tenantContext.availableTenantIds.length === 0}>
                      {casdoor.tenantContext.availableTenantIds.length === 0 ? <option value="">{localize("settings.casdoor.noAvailableTenants", "No available tenants")}</option> : casdoor.tenantContext.availableTenantIds.map((tenantId) => <option key={tenantId} value={tenantId}>{tenantId}</option>)}
                    </select>
                  </div>
                </div>
                <p className="settings-hint">
                  {localize("settings.casdoor.tenantCapabilities", "Current tenant capabilities: {0}", casdoor.tenantContext.membership?.capabilities.length ? casdoor.tenantContext.membership.capabilities.join(", ") : localize("settings.casdoor.defaultDeny", "Default deny"))}
                </p>
                <p className="settings-hint">
                  {localize("settings.casdoor.tenantPlanPrefix", "Tenant billing plan:")}{" "}
                  {casdoor.tenantContext.plan ? (
                    <>
                      <span className="settings-tag" data-testid="casdoor-tenant-plan">{casdoor.tenantContext.plan}</span>
                      {Object.keys(casdoor.tenantContext.plansByTenantId ?? {}).length > 1 ? <span> · {localize("settings.casdoor.availablePlans", "Available plans {0}", Object.entries(casdoor.tenantContext.plansByTenantId ?? {}).map(([tid, p]) => `${tid}=${p}`).join(", "))}</span> : null}
                    </>
                  ) : localize("settings.casdoor.planNotConfigured", "Not configured (set free / team / enterprise in Casdoor Organization -> plan field)")}
                </p>
                {credits ? (
                  <div className="account-section" data-testid="casdoor-credit-account">
                    <h4>{localize("settings.casdoor.creditsHeading", "NinIDE Credit Account")}</h4>
                    <p className="settings-hint">
                      {localize("settings.casdoor.balancePrefix", "Balance:")} <strong>{credits.balance.toLocaleString()}</strong> {localize("settings.casdoor.pointsUnit", "credits")} · {localize("settings.casdoor.available", "Available: {0}", credits.available.toLocaleString())} · {localize("settings.casdoor.reserved", "Reserved: {0}", credits.reserved.toLocaleString())} · {localize("settings.casdoor.consumed", "Lifetime consumed: {0}", credits.lifetimeConsumed.toLocaleString())} · {localize("settings.casdoor.expired", "Expired: {0}", credits.lifetimeExpired.toLocaleString())}
                    </p>
                    <p className="settings-hint">
                      {localize("settings.casdoor.creditsNote", "Credits are NinIDE commercial billing units; Casdoor tokens handle identity only and New API tokens handle the model gateway without replacing each other.")}
                    </p>
                    {creditLedger.length > 0 ? <ul className="shortcuts-list">{creditLedger.slice(0, 8).map((entry) => <li key={entry.id} className="shortcuts-list__row"><span className="shortcuts-list__action">{entry.type} · {entry.amount.toLocaleString()} {localize("settings.casdoor.pointsUnit", "credits")}</span><span className="shortcuts-list__key">{entry.model ?? "—"} · {new Date(entry.createdAt).toLocaleString()}{entry.expiresAt ? ` · ${localize("settings.casdoor.validUntil", "Expires {0}", new Date(entry.expiresAt).toLocaleString())}` : ""}</span></li>)}</ul> : <p className="settings-hint">{localize("settings.casdoor.noLedgerEntries", "No credit ledger entries yet.")}</p>}
                    {aiCapabilities && !("configured" in aiCapabilities) ? <p className="settings-hint" data-testid="casdoor-ai-capabilities">{localize("settings.casdoor.aiCapabilities", "New API capabilities: {0}", aiCapabilities.models.length ? aiCapabilities.models.map((model) => `${model.id} (${Object.entries(model.capabilities).filter(([, capability]) => capability.supported).map(([protocol]) => protocol).join(", ") || localize("settings.casdoor.undeclared", "Undeclared")})`).join("; ") : localize("settings.casdoor.noModelsReturned", "No models returned"))}</p> : null}
                    {commercialCatalog && !("configured" in commercialCatalog) ? <div data-testid="casdoor-commercial-model-catalog"><p className="settings-hint">{localize("settings.casdoor.commercialCatalog", "Commercial model catalog ({0}): {1}", commercialCatalog.group ?? localize("settings.casdoor.defaultGroup", "Default Group"), commercialCatalog.models.length ? commercialCatalog.models.map((model) => `${model.id} (${model.sellable ? localize("settings.casdoor.sellable", "Sellable") : localize("settings.casdoor.notSellableReason", "Not sellable: {0}", model.reason ?? localize("settings.casdoor.gateFailed", "Gate check failed"))}, ${model.pricing.inputPointsPerThousand}/${model.pricing.outputPointsPerThousand} credits/K tokens${model.grossMarginPercent === undefined ? "" : localize("settings.casdoor.grossMargin", ", est. margin {0}%", model.grossMarginPercent)})`).join("; ") : localize("settings.casdoor.noModelsReturned", "No models returned"))}</p><p className="settings-hint">{localize("settings.casdoor.sellableGateNote", "Sellable gate: capability catalog, Chat Completions, verified usage, provider cost baseline, currency-matched paid plans, and target gross margin must all pass; unconfigured catalogs default to non-sellable.")}</p></div> : null}
                  </div>
                ) : casdoor.config.configured ? <p className="settings-hint">{localize("settings.casdoor.ledgerNotEnabled", "Enterprise credit ledger is not enabled: configure Resource Gateway. New API quotas are never displayed as NinIDE credits.")}</p> : null}
                <p className="settings-hint" data-testid="casdoor-custom-fields-hint">{localize("settings.casdoor.customFieldsLabel", "Organization custom fields")}</p>
                <p className="settings-hint" data-testid="casdoor-org-branding-hint">{localize("settings.casdoor.orgBrandingPrefix", "Tenant branding (white-label):")}{" "}{orgBranding ? <><span className="settings-tag">{orgBranding.displayName ?? orgBranding.name}</span>{orgBranding.logo ? <span> · {localize("settings.casdoor.logoConfigured", "Logo configured (base64 length {0})", orgBranding.logo.length)}</span> : null}{orgBranding.websiteUrl ? <span> · {localize("settings.casdoor.websitePrefix", "Website {0}", orgBranding.websiteUrl)}</span> : null}</> : (orgBrandingLoading ? <Skeleton width={72} height={13} borderRadius={4} /> : localize("settings.casdoor.brandingUnconfigured", "Not configured (set displayName / logo / websiteUrl in Casdoor Organization)"))} <button type="button" className="settings-reset" onClick={loadOrgBranding} disabled={orgBrandingLoading}>{localize("settings.casdoor.refreshBranding", "Refresh Branding")}</button></p>
                <p className="settings-hint" data-testid="casdoor-custom-fields-hint-prefix">{localize("settings.casdoor.customFieldsPrefix", "Organization custom fields:")}{" "}{casdoorSummary.identity.customFields && Object.keys(casdoorSummary.identity.customFields).length > 0 ? <><span className="settings-tag">{localize("settings.casdoor.itemCount", "{0} items", Object.keys(casdoorSummary.identity.customFields).length)}</span>{Object.entries(casdoorSummary.identity.customFields).map(([k, v]) => ` · ${k}=${String(v)}`).join("")}</> : localize("settings.casdoor.customFieldsUnconfigured", "Not configured (enable Custom signup fields in Casdoor Application, e.g. department / employeeId)")}</p>
                <p className="settings-hint">{localize("settings.casdoor.capabilitiesPrefix", "Capabilities: {0}", casdoorSummary.identity.capabilities.length ? casdoorSummary.identity.capabilities.join(", ") : localize("settings.casdoor.defaultDenyCapabilities", "Default deny (no enterprise capabilities granted)"))}</p>
                <div className="settings-actions">
                  <button type="button" className="settings-button" onClick={openManagement} disabled={!casdoor.tenantContext.membership?.isTenantAdmin && !casdoorSummary.identity.isAdmin}>{localize("settings.casdoor.openConsole", "Open Casdoor Console")}</button>
                  <button type="button" className="settings-button" onClick={refresh} disabled={busy !== null}>{busy === "refresh" ? localize("settings.casdoor.refreshing", "Refreshing...") : localize("settings.casdoor.refreshSession", "Refresh Enterprise Session")}</button>
                  <button type="button" className="settings-button" onClick={logout} disabled={busy !== null}>{busy === "logout" ? localize("settings.casdoor.signingOut", "Signing out...") : localize("settings.casdoor.signOut", "Sign Out of Enterprise Account")}</button>
                </div>
                <div className="account-section">
                  <h3>{localize("settings.casdoor.adminHeading", "Casdoor Organizations, Roles, Permissions & Rules")}</h3>
                  {canTenantGovern ? (
                    <>
                      <p className="settings-hint">{localize("settings.casdoor.adminApiHintPrefix", "Reads tenant data via Casdoor admin APIs")} (<code>get-users / get-organizations / get-roles / get-permissions / get-groups / get-rules</code>); {localize("settings.casdoor.adminApiHintSuffix", "access tokens remain in the main process and the renderer never touches credentials.")}</p>
                      <div className="settings-actions">
                        <button type="button" className="settings-button" onClick={loadAdminOverview} disabled={adminLoading}>{adminLoading ? localize("settings.casdoor.loading", "Loading...") : localize("settings.casdoor.refreshOrgOverview", "Refresh Org Overview")}</button>
                        <button type="button" className="settings-button" onClick={loadAudit}>{localize("settings.casdoor.viewAuthAudit", "View Auth Audit")}</button>
                      <button type="button" className="settings-button" onClick={loadTenantPolicy}>{localize("settings.casdoor.viewTenantPolicy", "View Tenant Governance")}</button>
                      <button type="button" className="settings-button" onClick={loadTenantAudit}>{localize("settings.casdoor.viewTenantAudit", "View Tenant Audit")}</button>
                      <button type="button" className="settings-button" onClick={loadMemberRevocations} disabled={!canTenantLifecycle}>{memberRevocations ? localize("settings.casdoor.refreshRevocations", "Refresh Revoked Members") : localize("settings.casdoor.viewRevocations", "View Revoked Members")}</button>
                      <button type="button" className="settings-button" onClick={loadGatewayHealth}>{gatewayHealth ? localize("settings.casdoor.refreshGatewayHealth", "Refresh Gateway Health") : localize("settings.casdoor.viewGatewayHealth", "View Gateway Health")}</button>
                      <button type="button" className="settings-button" onClick={deliverTestWebhook} disabled={!canTenantGovern}>{localize("settings.casdoor.simulateWebhook", "Simulate Casdoor Webhook")}</button>
                      <button type="button" className="settings-button" onClick={loadWebhookSubscriptions} disabled={webhookSubscriptionsLoading || !canTenantGovern}>{webhookSubscriptionsLoading ? localize("settings.casdoor.loadingSubscriptions", "Loading subscriptions...") : localize("settings.casdoor.configureWebhooks", "Configure Webhook Subscriptions")}</button>
                    </div>
                    {adminError && <p className="settings-hint">Casdoor: {adminError}</p>}
                    {gatewayHealth && (
                      <div className="account-section">
                        <h4>{localize("settings.casdoor.gatewayHealthHeading", "Enterprise Resource Gateway Health")}</h4>
                        {"configured" in gatewayHealth && gatewayHealth.configured === false ? (
                          <p className="settings-hint">{localize("settings.casdoor.gatewayUnconfigured", "NINIDE_CASDOOR_RESOURCE_API_URL is not configured; using the local metadata registry (development/offline index only).")}</p>
                        ) : (
                          <p className="settings-hint">
                            {localize(
                              "settings.casdoor.gatewayStatusLine",
                              "Gateway status: {0} · Store: {1} · Version: {2} · Latency: {3}ms",
                              gatewayHealth.ok ? localize("settings.casdoor.healthy", "Healthy") : localize("settings.casdoor.degraded", "Degraded"),
                              gatewayHealth.store,
                              gatewayHealth.version,
                              gatewayHealth.latencyMs,
                            )}
                            {gatewayHealth.error ? localize("settings.casdoor.errorSuffix", " · Error: {0}", gatewayHealth.error) : ""}
                          </p>
                        )}
                      </div>
                    )}
                    {tenantHealth && !("configured" in tenantHealth && tenantHealth.configured === false) && (
                      <div className="account-section">
                        <h4>{localize("settings.casdoor.tenantHealthHeading", "Active Tenant Health Summary")}</h4>
                        <p className="settings-hint">
                          {localize("settings.casdoor.tenantHealthLine", "Tenant: {0} · Policy: {1} · Resource quota: {2} · Kill switch: {3} · Tokens today: {4}{5} · Model allowlist: {6} · MCP allowlist: {7} · Revoked members: {8}", tenantHealth.tenantId, tenantHealth.policy.status, tenantHealth.policy.maxResources, tenantHealth.policy.killSwitch ? localize("settings.casdoor.on", "On") : localize("settings.casdoor.off", "Off"), tenantHealth.policy.tokensUsedToday, tenantHealth.policy.maxTokensPerDay === undefined ? localize("settings.casdoor.unlimitedParen", " (unlimited)") : ` / ${tenantHealth.policy.maxTokensPerDay}`, tenantHealth.policy.modelAllowlist, tenantHealth.policy.mcpAllowlist, tenantHealth.revokedMembers)}
                        </p>
                        <p className="settings-hint">
                          {localize("settings.casdoor.resourceDistLine", "Resources: {0} · SIEM: {1}", Object.entries(tenantHealth.resources).map(([type, count]) => `${type}=${count}`).join(", ") || localize("settings.casdoor.none", "None"), tenantHealth.siem ? `${tenantHealth.siem.kind}${tenantHealth.siem.endpoint ? ` → ${tenantHealth.siem.endpoint}` : ""}${tenantHealth.siem.filePath ? ` → ${tenantHealth.siem.filePath}` : ""}` : localize("settings.casdoor.disabled", "Disabled"))}
                        </p>
                      </div>
                    )}
                    {webhookSubscriptions && (
                      <div className="account-section" data-testid="casdoor-webhook-subscriptions">
                        <h4>{localize("settings.casdoor.webhookSubsHeading", "Webhook Subscriptions (by Event Type)")}</h4>
                        <p className="settings-hint">
                          {localize("settings.casdoor.webhookSubsHint", "Active tenant: {0} · {1}. Disabling an event stops the main process from broadcasting it to the NinIDE renderer; Casdoor -> gateway signature verification stays unchanged.", adminOwner, webhookSubscriptions.source === "default-all" ? localize("settings.casdoor.defaultAllEvents", "All events subscribed by default") : localize("settings.casdoor.explicitFilter", "Explicit filter active"))}
                        </p>
                        <div className="settings-fields">
                          {CASDOOR_WEBHOOK_EVENT_TYPES.map((eventType) => (
                            <label key={eventType} className="settings-field">
                              <span>{eventType}</span>
                              <input type="checkbox" checked={webhookSubscriptions.eventTypes.includes(eventType)} onChange={() => void toggleWebhookSubscription(eventType)} disabled={webhookSubscriptionsSaving || !canTenantGovern} />
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                    {tenantPolicy && (
                      <div className="account-section">
                        <h4>{localize("settings.casdoor.tenantGovHeading", "Tenant Governance")}</h4>
                          <p className="settings-hint">
                            {localize("settings.casdoor.tenantGovStatusLine", "Status: {0} · Resource quota: {1} · Tokens today: {2}{3} · Updated: {4}", tenantPolicy.status === "active" ? localize("settings.casdoor.statusActive", "Active") : tenantPolicy.status === "archived" ? localize("settings.casdoor.statusArchived", "Archived") : localize("settings.casdoor.statusSuspended", "Suspended"), tenantPolicy.maxResources, tenantPolicy.tokensUsedToday ?? 0, tenantPolicy.maxTokensPerDay === undefined ? localize("settings.casdoor.unlimitedParen", " (unlimited)") : ` / ${tenantPolicy.maxTokensPerDay}`, new Date(tenantPolicy.updatedAt).toLocaleString())}
                          </p>
                          <div className="settings-fields">
                            <label className="settings-field"><span>{localize("settings.casdoor.tenantStatusLabel", "Tenant Status")}</span><select value={tenantPolicyDraft.status} onChange={(event) => setTenantPolicyDraft((draft) => ({ ...draft, status: event.target.value as CasdoorTenantPolicy["status"] }))}><option value="active">{localize("settings.casdoor.statusActive", "Active")}</option><option value="suspended">{localize("settings.casdoor.suspendAccess", "Suspend Resource Access")}</option><option value="archived">{localize("settings.casdoor.archiveReadOnly", "Archived (read-only audit retained)")}</option></select></label>
                            <label className="settings-field"><span>{localize("settings.casdoor.resourceQuotaLabel", "Resource Quota")}</span><input type="number" min="1" value={tenantPolicyDraft.maxResources} onChange={(event) => setTenantPolicyDraft((draft) => ({ ...draft, maxResources: event.target.value }))} /></label>
                            <label className="settings-field"><span>{localize("settings.casdoor.modelAllowlistLabel", "Model Allowlist")}</span><input value={tenantPolicyDraft.modelAllowlist} onChange={(event) => setTenantPolicyDraft((draft) => ({ ...draft, modelAllowlist: event.target.value }))} placeholder={localize("settings.casdoor.modelAllowlistPlaceholder", "provider/model, comma-separated; blank for unlimited")} /></label>
                            <label className="settings-field"><span>{localize("settings.casdoor.mcpAllowlistLabel", "MCP Allowlist")}</span><input value={tenantPolicyDraft.mcpAllowlist} onChange={(event) => setTenantPolicyDraft((draft) => ({ ...draft, mcpAllowlist: event.target.value }))} placeholder={localize("settings.casdoor.mcpAllowlistPlaceholder", "server-name, comma-separated; blank for unlimited")} /></label>
                            <label className="settings-field"><span>{localize("settings.casdoor.dailyTokenQuotaLabel", "Daily Token Quota")}</span><input type="number" min="0" value={tenantPolicyDraft.maxTokensPerDay} onChange={(event) => setTenantPolicyDraft((draft) => ({ ...draft, maxTokensPerDay: event.target.value }))} placeholder={localize("settings.casdoor.blankUnlimited", "Leave blank for unlimited")} /></label>
                            <label className="settings-field"><span>New API Group</span><input value={tenantPolicyDraft.newApiGroup} onChange={(event) => setTenantPolicyDraft((draft) => ({ ...draft, newApiGroup: event.target.value }))} placeholder={localize("settings.casdoor.apiGroupPlaceholder", "e.g. enterprise; blank for gateway default")} /></label>
                            <label className="settings-field"><span>{localize("settings.casdoor.killSwitchLabel", "Runtime Kill Switch")}</span><input type="checkbox" checked={tenantPolicyDraft.killSwitch} onChange={(event) => setTenantPolicyDraft((draft) => ({ ...draft, killSwitch: event.target.checked }))} />{localize("settings.casdoor.killSwitchDesc", "Pause agent prompts, automations, and team execution")}</label>
                          </div>
                          <button type="button" className="settings-button" onClick={saveTenantPolicy} disabled={adminAction !== null}>{adminAction === "tenant-policy" ? localize("settings.casdoor.saving", "Saving...") : localize("settings.casdoor.saveTenantGov", "Save Tenant Governance")}</button>
                        </div>
                      )}
                      {tenantAudit && (
                        <div className="account-section">
                          <p className="settings-hint">{localize("settings.casdoor.centralTenantAudit", "Centralized tenant audit: latest {0} entries.", tenantAudit.length)}</p>
                          {tenantAudit.length > 0 ? <ul className="shortcuts-list">{tenantAudit.slice(0, 10).map((event, index) => <li key={`${event.id ?? event.at}-${index}`} className="shortcuts-list__row"><span className="shortcuts-list__action">{event.event} · {event.outcome}</span><span className="shortcuts-list__key">{event.resource ?? "—"} · {new Date(event.at).toLocaleString()}</span></li>)}</ul> : <p className="settings-hint">{localize("settings.casdoor.noCentralAuditEvents", "No centralized audit events for the current tenant.")}</p>}
                        </div>
                      )}
                      {audit && (
                        <div className="account-section">
                          <p className="settings-hint">{localize("settings.casdoor.authAuditHeading", "Authorization audit: latest {0} entries (active tenant only; tokens, passwords, and provider secrets are never logged).", audit.length)}</p>
                          {audit.length > 0 ? <ul className="shortcuts-list">{audit.slice(0, 10).map((event) => <li key={event.id} className="shortcuts-list__row"><span className="shortcuts-list__action">{event.event} · {event.outcome}</span><span className="shortcuts-list__key">{event.resource ?? "—"} · {new Date(event.at).toLocaleString()}</span></li>)}</ul> : <p className="settings-hint">{localize("settings.casdoor.noAuditEvents", "No audit events for the current tenant.")}</p>}
                        </div>
                      )}
                      {memberRevocations && (
                        <div className="account-section">
                          <h4>{localize("settings.casdoor.revokedMembersHeading", "Revoked Members (Emergency Deny-List)")}</h4>
                          <p className="settings-hint">{localize("settings.casdoor.revokedMembersHintPrefix", "Visible only to")} <code>tenant.lifecycle.write</code> {localize("settings.casdoor.revokedMembersHintSuffix", "or platform admins; provides emergency revocation alongside Casdoor organizations, immediately rejecting active JWTs until restored. All revoke/restore actions are audited.")}</p>
                          {memberRevocations.length === 0 ? (
                            <p className="settings-hint">{localize("settings.casdoor.noRevocations", "No revocation records for the current tenant.")}</p>
                          ) : (
                            <ul className="shortcuts-list">
                              {memberRevocations.map((entry) => (
                                <li key={entry.subject} className="shortcuts-list__row">
                                  <span className="shortcuts-list__action">{entry.subject}</span>
                                  <span className="shortcuts-list__key">{localize("settings.casdoor.revokedAtLine", "Revoked {0} · By: {1}", new Date(entry.revokedAt ?? Date.now()).toLocaleString(), entry.revokedBy ?? "—")}{entry.reason ? localize("settings.casdoor.reasonSuffix", " · Reason: {0}", entry.reason) : ""}</span>
                                  <span className="settings-actions">
                                    <button type="button" className="settings-reset" onClick={() => restoreMember(entry.subject)} disabled={adminAction === `member-restore:${entry.subject}`}>{adminAction === `member-restore:${entry.subject}` ? localize("settings.casdoor.restoring", "Restoring...") : localize("settings.casdoor.restore", "Restore")}</button>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="settings-fields">
                            <label className="settings-field"><span>{localize("settings.casdoor.revokeMemberLabel", "Revoke member (owner/name)")}</span><input value={memberRevocationDraft.subject} onChange={(event) => setMemberRevocationDraft((draft) => ({ ...draft, subject: event.target.value }))} placeholder={`${adminOwner}/username`} /></label>
                            <label className="settings-field"><span>{localize("settings.casdoor.reasonLabel", "Reason")}</span><input value={memberRevocationDraft.reason} onChange={(event) => setMemberRevocationDraft((draft) => ({ ...draft, reason: event.target.value }))} placeholder={localize("settings.casdoor.reasonPlaceholder", "Offboarding / Security incident")} /></label>
                          </div>
                          <div className="settings-actions">
                            <button type="button" className="settings-button" onClick={() => revokeMember(memberRevocationDraft.subject, memberRevocationDraft.reason)} disabled={!canTenantLifecycle || adminAction !== null || !memberRevocationDraft.subject.trim()}>{adminAction?.startsWith("member-revoke:") ? localize("settings.casdoor.revoking", "Revoking...") : localize("settings.casdoor.revokeMemberBtn", "Revoke Member")}</button>
                          </div>
                        </div>
                      )}
                      {admin && (
                        <div className="account-section">
                          <p className="settings-hint">{localize("settings.casdoor.adminCountsLine", "Organizations: {0} · Users: {1} · Roles: {2} · Permissions: {3} · Groups: {4} · Rules: {5}", admin.organizations.length, admin.users.length, admin.roles.length, admin.permissions.length, admin.groups.length, admin.rules.length)}</p>
                          {admin.organizations.length === 0 && admin.users.length === 0 && admin.roles.length === 0 && admin.permissions.length === 0 && admin.groups.length === 0 && admin.rules.length === 0 ? (
                            <p className="settings-hint">{localize("settings.casdoor.noAdminData", "Casdoor: No organizations, users, roles, permissions, rules, or groups returned for the current tenant.")}</p>
                          ) : (
                            <>
                              {admin.organizations.length > 0 && (
                                <>
                                  <p className="settings-hint">{localize("settings.casdoor.orgsCount", "Organizations: {0}", admin.organizations.length)}</p>
                                  <ul className="shortcuts-list">
                                    {admin.organizations.slice(0, 12).map((organization) => (
                                      <li key={`${organization.owner}/${organization.name}`} className="shortcuts-list__row">
                                        <span className="shortcuts-list__action">{organization.owner}/{organization.name}</span>
                                        <span className="settings-actions"><button type="button" className="settings-reset" onClick={() => editOrganization(organization)}>{localize("settings.casdoor.edit", "Edit")}</button><button type="button" className="settings-reset" onClick={() => deleteOrganization(organization)} disabled={organization.name === "built-in" || adminAction === `delete-organization:${organization.name}`}>{organization.name === "built-in" ? localize("settings.casdoor.builtin", "Built-in") : adminAction === `delete-organization:${organization.name}` ? localize("settings.casdoor.deleting", "Deleting...") : localize("settings.casdoor.delete", "Delete")}</button></span>
                                      </li>
                                    ))}
                                  </ul>
                                  {admin.organizations.filter((organization) => editing === editKey("organization", organization.owner, organization.name)).map((organization) => (
                                    <div key={`edit-${organization.owner}/${organization.name}`} className="account-section"><div className="settings-fields"><label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={organizationDraft.displayName} onChange={(event) => setOrganizationDraft((draft) => ({ ...draft, displayName: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.website", "Website")}</span><input value={organizationDraft.websiteUrl} onChange={(event) => setOrganizationDraft((draft) => ({ ...draft, websiteUrl: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.disableSignin", "Disable Sign-in")}</span><input type="checkbox" checked={organizationDraft.disableSignin} onChange={(event) => setOrganizationDraft((draft) => ({ ...draft, disableSignin: event.target.checked }))} /></label></div><div className="settings-actions"><button type="button" className="settings-button" onClick={() => saveOrganization(organization)} disabled={adminAction !== null}>{localize("settings.casdoor.saveOrg", "Save Organization")}</button><button type="button" className="settings-reset" onClick={() => setEditing(null)}>{localize("settings.casdoor.cancel", "Cancel")}</button></div></div>
                                  ))}
                                </>
                              )}
                              {admin.roles.length > 0 && (
                                <>
                                  <p className="settings-hint">{localize("settings.casdoor.rolesCount", "Roles: {0}", admin.roles.length)}</p>
                                  <ul className="shortcuts-list">
                                    {admin.roles.slice(0, 12).map((role) => (
                                      <li key={`${role.owner}/${role.name}`} className="shortcuts-list__row">
                                        <span className="shortcuts-list__action">{role.name}{role.displayName ? ` · ${role.displayName}` : ""}</span>
                                        <span className="settings-actions"><button type="button" className="settings-reset" onClick={() => editRole(role)}>{localize("settings.casdoor.edit", "Edit")}</button><button type="button" className="settings-reset" onClick={() => deleteRole(role)} disabled={adminAction === `delete-role:${role.name}`}>{adminAction === `delete-role:${role.name}` ? localize("settings.casdoor.deleting", "Deleting...") : localize("settings.casdoor.delete", "Delete")}</button></span>
                                      </li>
                                    ))}
                                  </ul>
                                  {admin.roles.filter((role) => editing === editKey("role", role.owner, role.name)).map((role) => (
                                    <div key={`edit-${role.owner}/${role.name}`} className="account-section"><div className="settings-fields"><label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={roleDraft.displayName} onChange={(event) => setRoleDraft((draft) => ({ ...draft, displayName: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.users", "Users")}</span><input value={roleDraft.users} onChange={(event) => setRoleDraft((draft) => ({ ...draft, users: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.groups", "Groups")}</span><input value={roleDraft.groups} onChange={(event) => setRoleDraft((draft) => ({ ...draft, groups: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.inheritedRoles", "Inherited Roles")}</span><input value={roleDraft.roles} onChange={(event) => setRoleDraft((draft) => ({ ...draft, roles: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.enabled", "Enabled")}</span><input type="checkbox" checked={roleDraft.isEnabled} onChange={(event) => setRoleDraft((draft) => ({ ...draft, isEnabled: event.target.checked }))} /></label></div><div className="settings-actions"><button type="button" className="settings-button" onClick={() => saveRole(role)} disabled={adminAction !== null}>{localize("settings.casdoor.saveRole", "Save Role")}</button><button type="button" className="settings-reset" onClick={() => setEditing(null)}>{localize("settings.casdoor.cancel", "Cancel")}</button></div></div>
                                  ))}
                                </>
                              )}
                              {admin.permissions.length > 0 && (
                                <>
                                  <p className="settings-hint">{localize("settings.casdoor.permissionsCount", "Permissions: {0}", admin.permissions.length)}</p>
                                  <ul className="shortcuts-list">
                                    {admin.permissions.slice(0, 12).map((permission) => (
                                      <li key={`${permission.owner}/${permission.name}`} className="shortcuts-list__row">
                                        <span className="shortcuts-list__action">{permission.name} ({permission.effect ?? "allow"})</span>
                                        <span className="settings-actions"><button type="button" className="settings-reset" onClick={() => editPermission(permission)}>{localize("settings.casdoor.edit", "Edit")}</button><button type="button" className="settings-reset" onClick={() => deletePermission(permission)} disabled={permission.name === "permission-built-in" || adminAction === `delete-permission:${permission.name}`}>{adminAction === `delete-permission:${permission.name}` ? localize("settings.casdoor.deleting", "Deleting...") : permission.name === "permission-built-in" ? localize("settings.casdoor.builtin", "Built-in") : localize("settings.casdoor.delete", "Delete")}</button></span>
                                      </li>
                                    ))}
                                  </ul>
                                  {admin.permissions.filter((permission) => editing === editKey("permission", permission.owner, permission.name)).map((permission) => (
                                    <div key={`edit-${permission.owner}/${permission.name}`} className="account-section"><div className="settings-fields"><label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={permissionDraft.displayName} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, displayName: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.roles", "Roles")}</span><input value={permissionDraft.roles} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, roles: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.users", "Users")}</span><input value={permissionDraft.users} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, users: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.groups", "Groups")}</span><input value={permissionDraft.groups} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, groups: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.resources", "Resources")}</span><input value={permissionDraft.resources} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, resources: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.actions", "Actions")}</span><input value={permissionDraft.actions} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, actions: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.effect", "Effect")}</span><input value={permissionDraft.effect} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, effect: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.enabled", "Enabled")}</span><input type="checkbox" checked={permissionDraft.isEnabled} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, isEnabled: event.target.checked }))} /></label></div><div className="settings-actions"><button type="button" className="settings-button" onClick={() => savePermission(permission)} disabled={adminAction !== null}>{localize("settings.casdoor.savePermission", "Save Permission")}</button><button type="button" className="settings-reset" onClick={() => setEditing(null)}>{localize("settings.casdoor.cancel", "Cancel")}</button></div></div>
                                  ))}
                                </>
                              )}
                              {admin.users.length > 0 && (
                                <>
                                  <p className="settings-hint">{localize("settings.casdoor.usersCount", "Users: {0} (disable, restore, or delete accounts here)", admin.users.length)}</p>
                                  <ul className="shortcuts-list">
                                    {admin.users.slice(0, 12).map((user) => (
                                      <li key={`${user.owner}/${user.name}`} className="shortcuts-list__row">
                                        <span className="shortcuts-list__action">{user.name}{user.isAdmin ? " (admin)" : ""}{user.isForbidden ? ` · ${localize("settings.casdoor.disabled", "Disabled")}` : ""}</span>
                                        <span className="settings-actions">
                                          <button type="button" className="settings-reset" onClick={() => editUser(user)}>{localize("settings.casdoor.edit", "Edit")}</button>
                                          <button type="button" className="settings-reset" onClick={() => toggleUser(user)} disabled={adminAction === `user:${user.name}` || user.isAdmin}>{adminAction === `user:${user.name}` ? localize("settings.casdoor.saving", "Saving...") : user.isForbidden ? localize("settings.casdoor.restore", "Restore") : localize("settings.casdoor.disable", "Disable")}</button>
                                          <button type="button" className="settings-reset" onClick={() => deleteUser(user)} disabled={user.owner === "built-in" && user.name === "admin" || adminAction === `user-delete:${user.name}`}>{user.owner === "built-in" && user.name === "admin" ? localize("settings.casdoor.builtin", "Built-in") : adminAction === `user-delete:${user.name}` ? localize("settings.casdoor.deleting", "Deleting...") : localize("settings.casdoor.delete", "Delete")}</button>
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                  {admin.users.filter((user) => editing === editKey("user", user.owner, user.name)).map((user) => (
                                    <div key={`edit-${user.owner}/${user.name}`} className="account-section"><div className="settings-fields"><label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={userDraft.displayName} onChange={(event) => setUserDraft((draft) => ({ ...draft, displayName: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.email", "Email")}</span><input value={userDraft.email} onChange={(event) => setUserDraft((draft) => ({ ...draft, email: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.phone", "Phone")}</span><input value={userDraft.phone} onChange={(event) => setUserDraft((draft) => ({ ...draft, phone: event.target.value }))} /></label></div><div className="settings-actions"><button type="button" className="settings-button" onClick={() => saveUser(user)} disabled={adminAction !== null}>{localize("settings.casdoor.saveUser", "Save User")}</button><button type="button" className="settings-reset" onClick={() => setEditing(null)}>{localize("settings.casdoor.cancel", "Cancel")}</button></div></div>
                                  ))}
                                </>
                              )}
                              <div className="account-section">
                                <h4>{localize("settings.casdoor.addUserHeading", "Add User")}</h4>
                                <div className="settings-fields">
                                  <label className="settings-field"><span>{localize("settings.casdoor.username", "Username")}</span><input value={userDraft.name} onChange={(event) => setUserDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="employee" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={userDraft.displayName} onChange={(event) => setUserDraft((draft) => ({ ...draft, displayName: event.target.value }))} placeholder={localize("settings.casdoor.memberPlaceholder", "Enterprise member")} /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.email", "Email")}</span><input type="email" value={userDraft.email} onChange={(event) => setUserDraft((draft) => ({ ...draft, email: event.target.value }))} placeholder="employee@example.com" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.phone", "Phone")}</span><input value={userDraft.phone} onChange={(event) => setUserDraft((draft) => ({ ...draft, phone: event.target.value }))} placeholder="+1 555-0100" /></label>
                                </div>
                                <button type="button" className="settings-button" onClick={createUser} disabled={adminAction !== null}>{adminAction === "user-add" ? localize("settings.casdoor.creating", "Creating...") : localize("settings.casdoor.createUser", "Create User")}</button>
                              </div>
                              <div className="account-section">
                                <h4>{localize("settings.casdoor.inviteMemberHeading", "Invite Member (Casdoor Temporary Link)")}</h4>
                                <p className="settings-hint">{localize("settings.casdoor.inviteHint", "Generates a one-time invitation link via Casdoor /api/invite-user. New members automatically join the active organization; links expire in 72h by default and send email via Casdoor SMTP.")}</p>
                                <div className="settings-fields">
                                  <label className="settings-field"><span>{localize("settings.casdoor.email", "Email")}</span><input type="email" value={inviteDraft.email} onChange={(event) => setInviteDraft((draft) => ({ ...draft, email: event.target.value }))} placeholder="new-member@example.com" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.defaultRoleOpt", "Default Role (optional)")}</span><input value={inviteDraft.role} onChange={(event) => setInviteDraft((draft) => ({ ...draft, role: event.target.value }))} placeholder="built-in/ninide-member" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.defaultGroupOpt", "Default Group (optional)")}</span><input value={inviteDraft.group} onChange={(event) => setInviteDraft((draft) => ({ ...draft, group: event.target.value }))} placeholder="built-in/engineering" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.validHours", "Valid For (hours)")}</span><input type="number" min={1} max={720} value={inviteDraft.hoursValid} onChange={(event) => setInviteDraft((draft) => ({ ...draft, hoursValid: event.target.value }))} /></label>
                                </div>
                                <div className="settings-actions">
                                  <button type="button" className="settings-button" onClick={inviteUser} disabled={adminAction !== null || !canManageUsers}>{adminAction === "user-invite" ? localize("settings.casdoor.inviting", "Inviting...") : localize("settings.casdoor.generateInviteLink", "Generate Invite Link")}</button>
                                  {!canManageUsers && <span className="settings-hint">{localize("settings.casdoor.noUsersWritePerm", "Current tenant lacks users.write permission")}</span>}
                                </div>
                                {inviteResult && (
                                  <div className="account-section" data-testid="casdoor-invite-result">
                                    <h4>{localize("settings.casdoor.latestInviteHeading", "Latest Invitation")}</h4>
                                    <p className="settings-hint">{localize("settings.casdoor.inviteSentTo", "Sent to {0}.", inviteResult.email)}</p>
                                    {inviteResult.expiresAt && <p className="settings-hint">{localize("settings.casdoor.expiresAt", "Expires: {0}", inviteResult.expiresAt)}</p>}
                                    {inviteResult.link && (
                                      <label className="settings-field"><span>{localize("settings.casdoor.inviteLinkLabel", "Invite Link")}</span>
                                        <input readOnly value={inviteResult.link} onFocus={(event) => event.currentTarget.select()} />
                                      </label>
                                    )}
                                    {!inviteResult.link && inviteResult.token && (
                                      <label className="settings-field"><span>{localize("settings.casdoor.inviteTokenLabel", "Invite token (append to /signup?token=...)")}</span>
                                        <input readOnly value={inviteResult.token} onFocus={(event) => event.currentTarget.select()} />
                                      </label>
                                    )}
                                    {!inviteResult.link && !inviteResult.token && <p className="settings-hint">{localize("settings.casdoor.inviteSentViaSmtp", "Casdoor did not return a link or token; the email was sent via Casdoor SMTP.")}</p>}
                                  </div>
                                )}
                              </div>

                              <div className="account-section" data-testid="casdoor-security-center">
                                <h3>{localize("settings.casdoor.securityCenterHeading", "Account Security Center")}</h3>
                                <p className="settings-hint">{localize("settings.casdoor.securityCenterHint", "Manage sign-in providers, active devices, session revocation, and webhook security subscriptions for the active Casdoor account. Operations run in the main process and honor tenant permissions.")}</p>
                                <div className="settings-actions">
                                  <button type="button" className="settings-button" onClick={() => void loadSecurityCenter()} disabled={securityCenterLoading}>{securityCenterLoading ? localize("settings.casdoor.refreshingSecurity", "Refreshing security status...") : localize("settings.casdoor.refreshAllSecurity", "Refresh Security Status")}</button>
                                </div>
                                <p className="settings-hint" data-testid="casdoor-security-summary">{localize("settings.casdoor.securitySummaryLine", "Providers: {0} · Active Sessions: {1} · Webhooks: {2}", accountLinking ? localize("settings.casdoor.countItems", "{0}", accountLinking.rows.length) : localize("settings.casdoor.notLoaded", "Not loaded"), sessions ? localize("settings.casdoor.countItems", "{0}", sessions.rows.length) : localize("settings.casdoor.notLoaded", "Not loaded"), webhookSubscriptions ? (webhookSubscriptions.source === "default-all" ? localize("settings.casdoor.defaultAllShort", "Default all") : localize("settings.casdoor.eventCount", "{0} events", webhookSubscriptions.eventTypes.length)) : localize("settings.casdoor.notLoaded", "Not loaded"))}</p>
                              <div className="account-section" data-testid="casdoor-account-linking">
                                <h4>{localize("settings.casdoor.accountLinkingHeading", "Linked Accounts (Sign-In Providers)")}</h4>
                                <p className="settings-hint">{localize("settings.casdoor.accountLinkingHintPrefix", "Lists credentials bound in Casdoor via")} <code>get-account-linking-options</code>; {localize("settings.casdoor.accountLinkingHintSuffix", "unlinking calls")} <code>delete-account-linking-option</code>.</p>
                                <div className="settings-actions">
                                  <button type="button" className="settings-button" onClick={loadAccountLinking} disabled={accountLinkingLoading || !canManageUsers}>{accountLinkingLoading ? localize("settings.casdoor.loading", "Loading...") : localize("settings.casdoor.refreshLinkedProviders", "Refresh Linked Providers")}</button>
                                  {!canManageUsers && <span className="settings-hint">{localize("settings.casdoor.readOnlyNoUsersWrite", "Current tenant lacks users.write permission (read-only)")}</span>}
                                </div>
                                {accountLinkingError && <p className="settings-hint" data-testid="casdoor-account-linking-error">{localize("settings.casdoor.errorPrefix", "Error: {0}", accountLinkingError)}</p>}
                                {accountLinking && (
                                  <ul className="shortcuts-list" data-testid="casdoor-account-linking-list">
                                    {accountLinking.rows.length === 0 && <li className="shortcuts-list__row"><span className="settings-hint">{localize("settings.casdoor.noLinkedProviders", "No extra linked providers for this user.")}</span></li>}
                                    {accountLinking.rows.map((option, index) => (
                                      <li key={`${option.type ?? "provider"}-${option.identifier ?? index}`} className="shortcuts-list__row">
                                        <span className="shortcuts-list__action">
                                          {(option.type ?? option.provider ?? "unknown")}{option.identifier ? ` · ${option.identifier}` : ""}{option.displayName ? ` · ${option.displayName}` : ""}{option.enabled === false ? ` · ${localize("settings.casdoor.disabled", "Disabled")}` : ""}{option.linkedAt ? ` · ${localize("settings.casdoor.linkedAt", "Linked {0}", option.linkedAt)}` : ""}
                                        </span>
                                        <span className="settings-actions">
                                          <button type="button" className="settings-reset" onClick={() => unlinkAccount(option)} disabled={!canManageUsers || !option.type || !option.identifier || accountLinkingAction !== null}>{accountLinkingAction === `${option.type}:${option.identifier}` ? localize("settings.casdoor.unlinking", "Unlinking...") : localize("settings.casdoor.unlink", "Unlink")}</button>
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                              <div className="account-section">
                                <h4>{localize("settings.casdoor.activeSessionsHeading", "Active Sessions (Self-Service Sign-Out)")}</h4>
                                <p className="settings-hint">{localize("settings.casdoor.activeSessionsHintPrefix", "Lists all OIDC sessions via Casdoor")} <code>get-sessions</code> + <code>delete-session</code> {localize("settings.casdoor.activeSessionsHintSuffix", "so users can sign out individual or all devices.")}</p>
                                <div className="settings-actions">
                                  <button type="button" className="settings-button" onClick={loadSessions} disabled={sessionsLoading || !canManageUsers}>{sessionsLoading ? localize("settings.casdoor.loading", "Loading...") : localize("settings.casdoor.refreshActiveSessions", "Refresh Active Sessions")}</button>
                                  <button type="button" className="settings-reset" onClick={() => void revokeAllSessions()} disabled={bulkSessionLoading || sessionsLoading || !canManageUsers || !sessions || sessions.rows.length === 0}>{bulkSessionLoading ? localize("settings.casdoor.signingOutAll", "Signing out all...") : localize("settings.casdoor.signOutAllSessions", "Sign Out All Sessions")}</button>
                                  {!canManageUsers && <span className="settings-hint">{localize("settings.casdoor.readOnlyNoUsersWrite", "Current tenant lacks users.write permission (read-only)")}</span>}
                                </div>
                                {sessions && (
                                  <ul className="shortcuts-list" data-testid="casdoor-sessions-list">
                                    {sessions.rows.length === 0 && <li className="shortcuts-list__row"><span className="settings-hint">{localize("settings.casdoor.noActiveSessions", "No active sessions for this user.")}</span></li>}
                                    {sessions.rows.map((row, index) => (
                                      <li key={`${row.sessionId ?? "session"}-${index}`} className="shortcuts-list__row">
                                        <span className="shortcuts-list__action">
                                          {(row.application ?? "unknown")}{row.deviceName ? ` · ${row.deviceName}` : ""}{row.ip ? ` · ${row.ip}` : ""}{row.isOnline === false ? ` · ${localize("settings.casdoor.offline", "Offline")}` : row.isOnline === true ? ` · ${localize("settings.casdoor.online", "Online")}` : ""}{row.createdAt ? ` · ${localize("settings.casdoor.createdAt", "Created {0}", row.createdAt)}` : ""}{row.expiresAt ? ` · ${localize("settings.casdoor.expiresAtShort", "Expires {0}", row.expiresAt)}` : ""}
                                        </span>
                                        <span className="settings-actions">
                                          <button type="button" className="settings-reset" onClick={() => revokeSession(row.sessionId)} disabled={!canManageUsers || !row.sessionId || sessionAction !== null}>{sessionAction === row.sessionId ? localize("settings.casdoor.signingOutSession", "Signing out...") : localize("settings.casdoor.forceSignOut", "Force Sign-Out")}</button>
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                              <div className="account-section">
                                <h4>{localize("settings.casdoor.introspectHeading", "Token Introspection (RFC 7662)")}</h4>
                                <p className="settings-hint">{localize("settings.casdoor.introspectHintPrefix", "Calls Casdoor")} <code>/api/introspect</code> {localize("settings.casdoor.introspectHintSuffix", "to inspect access_token / refresh_token validity (exp / active / scope / sub) for debugging.")}</p>
                                <div className="settings-fields">
                                  <label className="settings-field"><span>Token</span><textarea value={introspectInput} onChange={(event) => setIntrospectInput(event.target.value)} placeholder="eyJhbGciOi..." rows={3} /></label>
                                </div>
                                <div className="settings-actions">
                                  <button type="button" className="settings-button" onClick={introspectToken} disabled={introspectLoading || !canManageUsers}>{introspectLoading ? localize("settings.casdoor.verifyingToken", "Verifying...") : localize("settings.casdoor.verifyToken", "Verify Token")}</button>
                                  {!canManageUsers && <span className="settings-hint">{localize("settings.casdoor.noUsersReadPerm", "Current tenant lacks users.read permission")}</span>}
                                </div>
                                {introspectResult && (
                                  <ul className="shortcuts-list" data-testid="casdoor-introspection-result">
                                    <li className="shortcuts-list__row">
                                      <span className="shortcuts-list__action">active · {String(introspectResult.active)}{introspectResult.sub ? ` · sub=${introspectResult.sub}` : ""}{introspectResult.username ? ` · user=${introspectResult.username}` : ""}{introspectResult.clientId ? ` · client=${introspectResult.clientId}` : ""}{introspectResult.scope ? ` · scope=${introspectResult.scope}` : ""}{introspectResult.tokenType ? ` · type=${introspectResult.tokenType}` : ""}{introspectResult.exp ? ` · exp=${new Date(introspectResult.exp * 1000).toISOString()}` : ""}{introspectResult.iat ? ` · iat=${new Date(introspectResult.iat * 1000).toISOString()}` : ""}</span>
                                    </li>
                                  </ul>
                                )}
                              </div>
                              </div>
                              <div className="account-section">
                                <h4>{localize("settings.casdoor.addOrgHeading", "Add Organization")}</h4>
                                <div className="settings-fields">
                                  <label className="settings-field"><span>{localize("settings.casdoor.name", "Name")}</span><input value={organizationDraft.name} onChange={(event) => setOrganizationDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="acme" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={organizationDraft.displayName} onChange={(event) => setOrganizationDraft((draft) => ({ ...draft, displayName: event.target.value }))} placeholder="Acme Corp" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.website", "Website")}</span><input value={organizationDraft.websiteUrl} onChange={(event) => setOrganizationDraft((draft) => ({ ...draft, websiteUrl: event.target.value }))} placeholder="https://example.com" /></label>
                                </div>
                                <button type="button" className="settings-button" onClick={createOrganization} disabled={adminAction !== null}>{adminAction === "organization" ? localize("settings.casdoor.creating", "Creating...") : localize("settings.casdoor.createOrg", "Create Organization")}</button>
                              </div>
                              <div className="account-section">
                                <h4>{localize("settings.casdoor.groups", "Groups")}</h4>
                                {admin.groups.length > 0 && <ul className="shortcuts-list">{admin.groups.slice(0, 12).map((group) => <li key={`${group.owner}/${group.name}`} className="shortcuts-list__row"><span className="shortcuts-list__action">{group.name}{group.displayName ? ` · ${group.displayName}` : ""}</span><span className="settings-actions"><button type="button" className="settings-reset" onClick={() => editGroup(group)}>{localize("settings.casdoor.edit", "Edit")}</button><button type="button" className="settings-reset" onClick={() => deleteGroup(group)} disabled={adminAction === `delete-group:${group.name}`}>{adminAction === `delete-group:${group.name}` ? localize("settings.casdoor.deleting", "Deleting...") : localize("settings.casdoor.delete", "Delete")}</button></span></li>)}</ul>}
                                {admin.groups.filter((group) => editing === editKey("group", group.owner, group.name)).map((group) => <div key={`edit-${group.owner}/${group.name}`} className="account-section"><div className="settings-fields"><label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={groupDraft.displayName} onChange={(event) => setGroupDraft((draft) => ({ ...draft, displayName: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.users", "Users")}</span><input value={groupDraft.users} onChange={(event) => setGroupDraft((draft) => ({ ...draft, users: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.parentGroup", "Parent Group")}</span><input value={groupDraft.parentId} onChange={(event) => setGroupDraft((draft) => ({ ...draft, parentId: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.manager", "Manager")}</span><input value={groupDraft.manager} onChange={(event) => setGroupDraft((draft) => ({ ...draft, manager: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.enabled", "Enabled")}</span><input type="checkbox" checked={groupDraft.isEnabled} onChange={(event) => setGroupDraft((draft) => ({ ...draft, isEnabled: event.target.checked }))} /></label></div><div className="settings-actions"><button type="button" className="settings-button" onClick={() => saveGroup(group)} disabled={adminAction !== null}>{localize("settings.casdoor.saveGroup", "Save Group")}</button><button type="button" className="settings-reset" onClick={() => setEditing(null)}>{localize("settings.casdoor.cancel", "Cancel")}</button></div></div>)}
                                <div className="settings-fields">
                                  <label className="settings-field"><span>{localize("settings.casdoor.name", "Name")}</span><input value={groupDraft.name} onChange={(event) => setGroupDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="engineering" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={groupDraft.displayName} onChange={(event) => setGroupDraft((draft) => ({ ...draft, displayName: event.target.value }))} placeholder="Engineering" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.usersCommaSep", "Users (comma-separated)")}</span><input value={groupDraft.users} onChange={(event) => setGroupDraft((draft) => ({ ...draft, users: event.target.value }))} placeholder="built-in/user1" /></label>
                                </div>
                                <button type="button" className="settings-button" onClick={createGroup} disabled={adminAction !== null}>{adminAction === "group" ? localize("settings.casdoor.creating", "Creating...") : localize("settings.casdoor.createGroup", "Create Group")}</button>
                              </div>
                              <div className="account-section">
                                <h4>{localize("settings.casdoor.addRoleHeading", "Add Role")}</h4>
                                <div className="settings-fields">
                                  <label className="settings-field"><span>{localize("settings.casdoor.name", "Name")}</span><input value={roleDraft.name} onChange={(event) => setRoleDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="ninide-member" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={roleDraft.displayName} onChange={(event) => setRoleDraft((draft) => ({ ...draft, displayName: event.target.value }))} placeholder="NinIDE Member" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.usersCommaSep", "Users (comma-separated)")}</span><input value={roleDraft.users} onChange={(event) => setRoleDraft((draft) => ({ ...draft, users: event.target.value }))} placeholder="built-in/user1" /></label>
                                </div>
                                <button type="button" className="settings-button" onClick={createRole} disabled={adminAction !== null}>{adminAction === "role" ? localize("settings.casdoor.creating", "Creating...") : localize("settings.casdoor.createRole", "Create Role")}</button>
                              </div>
                              <div className="account-section" data-testid="casdoor-rule-simulator">
                                <h4>{localize("settings.casdoor.ruleSimHeading", "Rule Policy Simulator (Casbin Debugger)")}</h4>
                                <p className="settings-hint">{localize("settings.casdoor.ruleSimHintPrefix", "Enter a")} <code>(subject, object, action)</code> {localize("settings.casdoor.ruleSimHintMid", "triple to evaluate against the Casdoor Enforcer via main process")} <code>authorizeResourceRemotely</code>.</p>
                                <div className="settings-fields">
                                  <label className="settings-field"><span>subject</span><input value={ruleSimDraft.subject} onChange={(event) => setRuleSimDraft((draft) => ({ ...draft, subject: event.target.value }))} placeholder="built-in/alice" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.simObjectLabel", "object (resource or resource ID)")}</span><input value={ruleSimDraft.object} onChange={(event) => setRuleSimDraft((draft) => ({ ...draft, object: event.target.value }))} placeholder="project:readme" /></label>
                                  <label className="settings-field"><span>action</span><input value={ruleSimDraft.action} onChange={(event) => setRuleSimDraft((draft) => ({ ...draft, action: event.target.value }))} placeholder="read" /></label>
                                </div>
                                <div className="settings-actions">
                                  <button type="button" className="settings-button" onClick={simulateRule} disabled={ruleSimRunning || !casdoor?.identity?.subject}>{ruleSimRunning ? localize("settings.casdoor.simRunning", "Evaluating...") : localize("settings.casdoor.simRunBtn", "Run Simulation")}</button>
                                  <button type="button" className="settings-reset" onClick={() => { setRuleSimDraft({ subject: "", object: "", action: "read" }); setRuleSimResult(null); }}>Reset</button>
                                </div>
                                {ruleSimResult && (
                                  <div className="account-section" data-testid="casdoor-rule-simulator-result">
                                    <h4>{localize("settings.casdoor.latestSimHeading", "Latest Simulation")}</h4>
                                    <p className="settings-hint">{localize("settings.casdoor.simInput", "Input: ({0}, {1}, {2})", ruleSimResult.request.subject, ruleSimResult.request.object, ruleSimResult.request.action)}</p>
                                    <p className="settings-hint">{localize("settings.casdoor.simTimestamp", "Executed at: {0}", ruleSimResult.ranAt)}</p>
                                    <p className="settings-hint">{localize("settings.casdoor.simDecision", "Decision:")} {ruleSimResult.allowed ? <span className="settings-tag" data-testid="casdoor-rule-simulator-allow">{localize("settings.casdoor.allowBadge", "Allow (allow)")}</span> : <span className="settings-tag" data-testid="casdoor-rule-simulator-deny">{localize("settings.casdoor.denyBadge", "Deny (deny)")}</span>}</p>
                                  </div>
                                )}
                              </div>
                              <div className="account-section">
                                <h4>{localize("settings.casdoor.addPermHeading", "Add Permission")}</h4>
                                <div className="settings-fields">
                                  <label className="settings-field"><span>{localize("settings.casdoor.name", "Name")}</span><input value={permissionDraft.name} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="ninide-workspace" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.displayName", "Display Name")}</span><input value={permissionDraft.displayName} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, displayName: event.target.value }))} placeholder="NinIDE Workspace" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.rolesCommaSep", "Roles (comma-separated)")}</span><input value={permissionDraft.roles} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, roles: event.target.value }))} placeholder="built-in/ninide-member" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.resourcesCommaSep", "Resources (comma-separated)")}</span><input value={permissionDraft.resources} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, resources: event.target.value }))} placeholder="workspace" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.actionsCommaSep", "Actions (comma-separated)")}</span><input value={permissionDraft.actions} onChange={(event) => setPermissionDraft((draft) => ({ ...draft, actions: event.target.value }))} placeholder="read,write" /></label>
                                </div>
                                <button type="button" className="settings-button" onClick={createPermission} disabled={adminAction !== null}>{adminAction === "permission" ? localize("settings.casdoor.creating", "Creating...") : localize("settings.casdoor.createPermission", "Create Permission")}</button>
                              </div>
                              {admin.rules.length > 0 ? (
                                <ul className="shortcuts-list">
                                  {admin.rules.slice(0, 10).map((rule) => (
                                    <li key={`${rule.owner}/${rule.name}`} className="shortcuts-list__row">
                                      <span className="shortcuts-list__action">{rule.owner}/{rule.name}</span>
                                      <span className="shortcuts-list__key">{rule.expressions ?? rule.action ?? "—"}</span>
                                      <span className="settings-actions"><button type="button" className="settings-reset" onClick={() => editRule(rule)}>{localize("settings.casdoor.edit", "Edit")}</button><button type="button" className="settings-reset" onClick={() => deleteRule(rule)} disabled={adminAction === `delete-rule:${rule.name}`}>{adminAction === `delete-rule:${rule.name}` ? localize("settings.casdoor.deleting", "Deleting...") : localize("settings.casdoor.delete", "Delete")}</button></span>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="settings-hint">{localize("settings.casdoor.noRules", "Rules: Casdoor returned no rules (/rules reports No data). Casdoor is authoritative and NinIDE does not cache rule state locally.")}</p>
                              )}
                              {admin.rules.filter((rule) => editing === editKey("rule", rule.owner, rule.name)).map((rule) => <div key={`edit-${rule.owner}/${rule.name}`} className="account-section"><div className="settings-fields"><label className="settings-field"><span>{localize("settings.casdoor.type", "Type")}</span><input value={ruleDraft.type} onChange={(event) => setRuleDraft((draft) => ({ ...draft, type: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.action", "Action")}</span><input value={ruleDraft.action} onChange={(event) => setRuleDraft((draft) => ({ ...draft, action: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.expression", "Expression")}</span><input value={ruleDraft.value} onChange={(event) => setRuleDraft((draft) => ({ ...draft, value: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.statusCode", "Status Code")}</span><input type="number" value={ruleDraft.statusCode} onChange={(event) => setRuleDraft((draft) => ({ ...draft, statusCode: event.target.value }))} /></label><label className="settings-field"><span>{localize("settings.casdoor.reasonLabel", "Reason")}</span><input value={ruleDraft.reason} onChange={(event) => setRuleDraft((draft) => ({ ...draft, reason: event.target.value }))} /></label></div><div className="settings-actions"><button type="button" className="settings-button" onClick={() => saveRule(rule)} disabled={adminAction !== null}>{localize("settings.casdoor.saveRule", "Save Rule")}</button><button type="button" className="settings-reset" onClick={() => setEditing(null)}>{localize("settings.casdoor.cancel", "Cancel")}</button></div></div>)}
                              <div className="account-section">
                                <h4>{localize("settings.casdoor.addRuleHeading", "Add Rule")}</h4>
                                <div className="settings-fields">
                                  <label className="settings-field"><span>{localize("settings.casdoor.name", "Name")}</span><input value={ruleDraft.name} onChange={(event) => setRuleDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="block-abuse" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.type", "Type")}</span><input value={ruleDraft.type} onChange={(event) => setRuleDraft((draft) => ({ ...draft, type: event.target.value }))} placeholder="IP" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.action", "Action")}</span><input value={ruleDraft.action} onChange={(event) => setRuleDraft((draft) => ({ ...draft, action: event.target.value }))} placeholder="Deny" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.expression", "Expression")}</span><input value={ruleDraft.value} onChange={(event) => setRuleDraft((draft) => ({ ...draft, value: event.target.value }))} placeholder="192.0.2.0/24" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.statusCode", "Status Code")}</span><input type="number" value={ruleDraft.statusCode} onChange={(event) => setRuleDraft((draft) => ({ ...draft, statusCode: event.target.value }))} placeholder="403" /></label>
                                  <label className="settings-field"><span>{localize("settings.casdoor.reasonLabel", "Reason")}</span><input value={ruleDraft.reason} onChange={(event) => setRuleDraft((draft) => ({ ...draft, reason: event.target.value }))} placeholder="blocked by policy" /></label>
                                </div>
                                <button type="button" className="settings-button" onClick={createRule} disabled={adminAction !== null}>{adminAction === "rule" ? localize("settings.casdoor.creating", "Creating...") : localize("settings.casdoor.createRule", "Create Rule")}</button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="settings-hint">{localize("settings.casdoor.noAdminPermsPrefix", "Current tenant lacks administrative permissions to call Casdoor admin APIs. Grant")} <code>tenant.settings.read</code> {localize("settings.casdoor.noAdminPermsSuffix", "or appropriate minimal permissions in Casdoor and sign in again.")}</p>
                  )}
                </div>
              </>
            ) : casdoor?.status === "configuration_needed" ? (
              <>
                <p className="settings-hint">{localize("settings.casdoor.configNeededHint", "Casdoor client ID is not configured. Enter the callback URI registered in your Casdoor application (with Verification code and WeChat providers enabled as needed).")}</p>
                <button type="button" className="settings-button" onClick={() => setShowCasdoorConfig((value) => !value)}>{showCasdoorConfig ? localize("settings.casdoor.collapseConfig", "Hide Config") : localize("settings.casdoor.configureCasdoor", "Configure Casdoor")}</button>
                {showCasdoorConfig && (
                  <div className="account-section">
                    <label className="settings-field"><span>Issuer / Server URL</span><input value={casdoorDraft.issuer} onChange={(event) => setCasdoorDraft((draft) => ({ ...draft, issuer: event.target.value }))} placeholder="https://casdoor.example.com" /></label>
                    <label className="settings-field"><span>Application client ID</span><input value={casdoorDraft.clientId} onChange={(event) => setCasdoorDraft((draft) => ({ ...draft, clientId: event.target.value }))} placeholder={localize("settings.casdoor.clientIdPlaceholder", "Casdoor application clientId")} /></label>
                    <label className="settings-field"><span>Redirect URI</span><input value={casdoorDraft.redirectUri} onChange={(event) => setCasdoorDraft((draft) => ({ ...draft, redirectUri: event.target.value }))} placeholder="casdoor://localhost/callback" /></label>
                    <label className="settings-field"><span>{localize("settings.casdoor.smsProviderLabel", "SMS Provider Hint")}</span><input value={casdoorDraft.smsProviderHint} onChange={(event) => setCasdoorDraft((draft) => ({ ...draft, smsProviderHint: event.target.value }))} placeholder="Verification code" /></label>
                    <label className="settings-field"><span>{localize("settings.casdoor.wechatProviderLabel", "WeChat Provider Hint")}</span><input value={casdoorDraft.wechatProviderHint} onChange={(event) => setCasdoorDraft((draft) => ({ ...draft, wechatProviderHint: event.target.value }))} placeholder="Wechat" /></label>
                    <button type="button" className="settings-button" onClick={saveCasdoorConfig}>{localize("settings.casdoor.saveConfigBtn", "Save Config")}</button>
                  </div>
                )}
                {null}
                <div className="settings-actions">
                  <button
                    type="button"
                    className="settings-button"
                    onClick={() => setShowCasdoorConfig(true)}
                    title={localize("settings.casdoor.fillConfigFirstTitle", "Enter Issuer / client ID / Redirect URI before signing in")}
                  >
                    {localize("settings.casdoor.enterpriseLoginBtn", "Enterprise Sign-In")}
                  </button>
                  <button
                    type="button"
                    className="settings-button"
                    onClick={() => setShowCasdoorConfig(true)}
                    title={localize("settings.casdoor.fillSmsFirstTitle", "Configure SMS provider before signing in")}
                  >
                    {localize("settings.casdoor.smsLoginBtn", "SMS Sign-In")}
                  </button>
                  <button
                    type="button"
                    className="settings-button"
                    onClick={() => setShowCasdoorConfig(true)}
                    title={localize("settings.casdoor.fillWechatFirstTitle", "Configure WeChat provider before signing in")}
                  >
                    {localize("settings.casdoor.wechatLoginBtn", "WeChat Sign-In")}
                  </button>
                </div>
                <p className="settings-hint">{localize("settings.casdoor.completeConfigPrompt", "Complete the configuration above before opening the Casdoor sign-in page.")}</p>
              </>
            ) : (
              <>
                <p className="settings-hint">{localize("settings.casdoor.signedOutHint", "Not signed in to an enterprise account. Local/BYOK features remain available; enterprise organizations, roles, and protected capabilities default to deny.")}</p>
                {loginCapabilities && (
                  <div className="account-section">
                    <p className="settings-hint">{localize("settings.casdoor.loginCapsLine", "Sign-in capabilities: Enterprise {0} · SMS {1} · WeChat {2}", loginCapabilities.enterprise.enabled ? localize("settings.casdoor.configured", "Configured") : localize("settings.casdoor.notConfigured", "Not configured"), loginCapabilities.sms.enabled ? localize("settings.casdoor.configured", "Configured") : localize("settings.casdoor.notConfigured", "Not configured"), loginCapabilities.wechat.enabled ? localize("settings.casdoor.configured", "Configured") : localize("settings.casdoor.notConfigured", "Not configured"))}</p>
                    {!loginCapabilities.enterprise.enabled && <p className="settings-hint">{localize("settings.casdoor.enterpriseReasonPrefix", "Enterprise:")} {loginCapabilities.enterprise.reason}</p>}
                    {!loginCapabilities.sms.enabled && <p className="settings-hint">{localize("settings.casdoor.smsReasonPrefix", "SMS:")} {loginCapabilities.sms.reason}</p>}
                    {!loginCapabilities.wechat.enabled && <p className="settings-hint">{localize("settings.casdoor.wechatReasonPrefix", "WeChat:")} {loginCapabilities.wechat.reason}</p>}
                  </div>
                )}
                <div className="settings-actions">
                  <button type="button" className="settings-button" onClick={() => login("default")} disabled={busy !== null || casdoor?.config.configured === false}>{busy === "default" ? localize("settings.casdoor.opening", "Opening...") : localize("settings.casdoor.enterpriseLoginBtn", "Enterprise Sign-In")}</button>
                  <button type="button" className="settings-button" onClick={() => login("sms")} disabled={busy !== null || casdoor?.config.configured === false || loginCapabilities?.sms.enabled !== true}>{busy === "sms" ? localize("settings.casdoor.opening", "Opening...") : localize("settings.casdoor.smsLoginBtn", "SMS Sign-In")}</button>
                  <button type="button" className="settings-button" onClick={() => login("wechat")} disabled={busy !== null || casdoor?.config.configured === false || loginCapabilities?.wechat.enabled !== true}>{busy === "wechat" ? localize("settings.casdoor.opening", "Opening...") : localize("settings.casdoor.wechatLoginBtn", "WeChat Sign-In")}</button>
                </div>
              </>
            )}
            {message && <p className="settings-hint">{message}</p>}
            {casdoor?.error && <p className="settings-hint">Casdoor: {casdoor.error}</p>}
          </div>
        </>
      )}
    </SectionShell>
  );
}

export function AgentSettingsPanel() {
  const agentPaths = useAgentPaths();
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [servers, setServers] = useState<McpServerEntry[]>([]);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sk, mc, cmd] = await Promise.all([
        skillsList().catch(() => [] as SkillInfo[]),
        mcpList().catch(() => [] as McpServerEntry[]),
        commandsList().catch(() => [] as SlashCommand[]),
      ]);
      setSkills(sk);
      setServers(mc);
      setCommands(cmd);
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ""));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const enabledSkills = skills.filter((s) => s.enabled);
  const disabledSkills = skills.filter((s) => !s.enabled);
  const enabledServers = servers.filter((s) => s.enabled);
  const disabledServers = servers.filter((s) => !s.enabled);
  const builtinCommands = commands.filter((c) => !c.source || c.source === "builtin");
  const skillCommands = commands.filter((c) => c.source === "skill");
  const pluginCommands = commands.filter((c) => c.source === "plugin");

  return (
    <SectionShell
      title="Agent Settings"
      desc="Overview of loaded skills, MCP connectors, and slash commands."
    >
      <div className="settings-actions">
        <button className="settings-btn" onClick={reload} disabled={loading}>
          <RefreshCw size={14} /> {loading ? localize("settings.agent.loading", "Loading...") : localize("settings.agent.refresh", "Refresh")}
        </button>
      </div>

      {loading ? (
        <div role="status" aria-busy="true">
          <Skeleton count={8} height={24} />
        </div>
      ) : (
        <>
      {error && <p className="settings-msg settings-msg--warn">{localize("settings.agent.loadFailed", "Load failed: {0}", error)}</p>}

      {null}
      <div className="agent-stats">
        <div className="agent-stats__item">
          <div className="agent-stats__num">{enabledSkills.length}</div>
          <div className="agent-stats__label">{localize("settings.agent.enabledSkills", "Enabled Skills")}</div>
          {disabledSkills.length > 0 && (
            <div className="agent-stats__sub">{localize("settings.agent.disabledSub", "+ {0} disabled", disabledSkills.length)}</div>
          )}
        </div>
        <div className="agent-stats__item">
          <div className="agent-stats__num">{enabledServers.length}</div>
          <div className="agent-stats__label">{localize("settings.agent.connectedMcp", "Connected MCP")}</div>
          {disabledServers.length > 0 && (
            <div className="agent-stats__sub">{localize("settings.agent.disabledSub", "+ {0} disabled", disabledServers.length)}</div>
          )}
        </div>
        <div className="agent-stats__item">
          <div className="agent-stats__num">{commands.length}</div>
          <div className="agent-stats__label">{localize("settings.agent.slashCommandsLabel", "Slash Commands")}</div>
          <div className="agent-stats__sub">
            {localize("settings.agent.commandBreakdown", "{0} built-in · {1} skill · {2} plugin", builtinCommands.length, skillCommands.length, pluginCommands.length)}
          </div>
        </div>
      </div>

      {null}
      <details className="agent-section" open>
        <summary className="agent-section__title">
          {localize("settings.agent.skillsHeading", "Skills ({0})", skills.length)}
        </summary>
        <div className="agent-section__body">
          {skills.length === 0 ? (
            <p className="settings-hint">{localize("settings.agent.noSkillsHint", "No skills yet. Add them in the Experts, Skills & Connectors panel.")}</p>
          ) : (
            <ul className="agent-list">
              {skills.map((s) => (
                <li
                  key={s.name + (s.path ?? "")}
                  className={`agent-list__item ${s.enabled ? "" : "agent-list__item--muted"}`}
                >
                  <span className="agent-list__name">{s.displayName ?? s.name}</span>
                  {s.scope && (
                    <span className="agent-list__badge">{scopeLabel(s.scope)}</span>
                  )}
                  <span
                    className={`agent-list__status ${
                      s.enabled ? "agent-list__status--on" : "agent-list__status--off"
                    }`}
                  >
                    {s.enabled ? localize("settings.agent.enabled", "Enabled") : localize("settings.agent.disabled", "Disabled")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {null}
      <details className="agent-section">
        <summary className="agent-section__title">
          {localize("settings.agent.mcpConnectorsHeading", "MCP Connectors ({0})", servers.length)}
        </summary>
        <div className="agent-section__body">
          {servers.length === 0 ? (
            <p className="settings-hint">
              {localize("settings.agent.noMcpPrefix", "No connectors yet. Install under Experts, Skills & Connectors -> Connectors above, or edit")} <code>mcpServers</code> {localize("settings.agent.noMcpMid", "in")} <code>{agentPaths.mcpConfig}</code>{" "}
              {localize("settings.agent.noMcpSuffix", "(NinIDE no longer reads or writes pi config.toml).")}
            </p>
          ) : (
            <ul className="agent-list">
              {servers.map((s) => (
                <li
                  key={s.name}
                  className={`agent-list__item ${s.enabled ? "" : "agent-list__item--muted"}`}
                >
                  <span className="agent-list__name">{s.name}</span>
                  {s.transport && (
                    <span className="agent-list__badge">{s.transport}</span>
                  )}
                  {s.source && (
                    <span className="agent-list__badge">{scopeLabel(s.source)}</span>
                  )}
                  <span
                    className={`agent-list__status ${
                      s.enabled ? "agent-list__status--on" : "agent-list__status--off"
                    }`}
                  >
                    {s.enabled ? localize("settings.agent.enabled", "Enabled") : localize("settings.agent.disabled", "Disabled")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {null}
      <details className="agent-section">
        <summary className="agent-section__title">
          {localize("settings.agent.slashCommandsHeading", "Slash Commands ({0})", commands.length)}
        </summary>
        <div className="agent-section__body">
          {commands.length === 0 ? (
            <p className="settings-hint">{localize("settings.agent.noCommands", "No commands yet.")}</p>
          ) : (
            <ul className="agent-list">
              {commands.map((c) => (
                <li key={c.name} className="agent-list__item">
                  <code className="agent-list__name">/{c.name}</code>
                  {c.source && (
                    <span className="agent-list__badge">{c.source}</span>
                  )}
                  {c.description && (
                    <span className="agent-list__desc">{c.description}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      <p className="settings-hint">
        {localize("settings.agent.manageHint", "Enable, disable, add, or remove items from the main Experts, Skills & Connectors panel, then click Refresh to inspect updated state.")}
      </p>
        </>
      )}
    </SectionShell>
  );
}

const PERMISSION_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Pi default (ask every time)" },
  { value: "allow_once", label: "Allow once" },
  { value: "always_allow_this_session", label: "Always allow this session" },
  { value: "always_allow_all_sessions", label: "Always allow all sessions" },
  { value: "deny_once", label: "Deny once" },
  { value: "always_deny_all_sessions", label: "Always deny all sessions" },
];

export function AssistantSettingsPanel() {
  const agentPaths = useAgentPaths();
  const [agents, setAgents] = useState<AgentEntry[]>([]);
  const [providers, setProviders] = useState<ModelOptionRow[]>([]);
  const [defaults, setDefaults] = useState<AgentDefaults | null>(null);
  const [draft, setDraft] = useState<AgentDefaults>({
    defaultModel: "",
    defaultPermission: "",
    rememberToolApprovals: undefined,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [ag, prov, def] = await Promise.all([
        agentsList().catch(() => [] as AgentEntry[]),
        providersList()
          .then(flattenModels)
          .catch(() => [] as ModelOptionRow[]),
        agentsDefaultsGet(),
      ]);
      setAgents(ag);
      setProviders(prov);
      setDefaults(def);
      setDraft(def);
      setDirty(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const update = (patch: Partial<AgentDefaults>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      await agentsDefaultsSave(draft);
      setDefaults(draft);
      setDirty(false);
      setMsg(localize("settings.assistant.saved", "Saved (takes effect after restarting pi)"));
    } catch (e) {
      setMsg(localize("settings.assistant.saveFailed", "Save failed: {0}", String(e).replace(/^Error:\s*/, "")));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = () => {
    if (defaults) {
      setDraft(defaults);
      setDirty(false);
    }
  };

  return (
    <SectionShell
      title="Assistant Settings"
      desc={localize("settings.assistant.sectionDesc", "Manage assistant roles ({0}/*.md) and default model/permission preferences for new sessions. Preferences save to {1}/settings.json.", agentPaths.agents, agentPaths.home)}
    >
      {loading ? (
        <div className="settings-hint" role="status" aria-busy="true">
          <Skeleton count={5} height={24} />
        </div>
      ) : (
        <>
          {null}
          <details className="agent-section" open>
            <summary className="agent-section__title">{localize("settings.assistant.configuredCount", "Configured Assistants ({0})", agents.length)}</summary>
            <div className="agent-section__body">
              {agents.length === 0 ? (
                <p className="settings-hint">
                  {localize("settings.assistant.nonePrefix", "No assistants yet. Create from templates in the Assistants panel or place .md files in")} <code>{agentPaths.agents}/</code>.
                </p>
              ) : (
                <ul className="agent-list">
                  {agents.map((a) => (
                    <li key={a.path} className="agent-list__item">
                      <span className="agent-list__name">{a.name}</span>
                      <span className="agent-list__badge">
                        {a.scope === "user" ? localize("settings.assistant.userScope", "User") : localize("settings.assistant.projectScope", "Project")}
                      </span>
                      {a.description && <span className="agent-list__desc">{a.description}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>

          {null}
          <div className="settings-row">
            <div className="settings-row__label">
              <span>{localize("settings.assistant.defaultModelLabel", "Default Model for New Sessions")}</span>
            </div>
            <div className="settings-row__control">
              <select
                className="agent-select"
                value={draft.defaultModel}
                onChange={(e) => update({ defaultModel: e.target.value })}
              >
                <option value="">{localize("settings.assistant.piBuiltinDefault", "Pi built-in default")}</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.id})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="settings-hint">
            {localize("settings.assistant.defaultModelHintPrefix", "Maps to")} <code>[models] default</code>. {localize("settings.assistant.defaultModelHintSuffix", "Empty = use Pi built-in default (typically pi-build).")}
          </p>

          {null}
          <div className="settings-row">
            <div className="settings-row__label">
              <Shield size={16} />
              <span>{localize("settings.assistant.firstPermChoice", "Initial Permission Prompt Choice")}</span>
            </div>
            <div className="settings-row__control">
              <select
                className="agent-select"
                value={draft.defaultPermission}
                onChange={(e) => update({ defaultPermission: e.target.value })}
              >
                {PERMISSION_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {null}
          <div className="settings-row">
            <div className="settings-row__label">
              <span>{localize("settings.assistant.showAlwaysAllowLabel", "Show \"Always Allow\" Option")}</span>
            </div>
            <div className="settings-row__control">
              <select
                className="agent-select"
                value={
                  draft.rememberToolApprovals === undefined
                    ? ""
                    : draft.rememberToolApprovals
                      ? "true"
                      : "false"
                }
                onChange={(e) =>
                  update({
                    rememberToolApprovals:
                      e.target.value === "" ? undefined : e.target.value === "true",
                  })
                }
              >
                <option value="">{localize("settings.assistant.piDefaultOpt", "Pi default")}</option>
                <option value="true">{localize("settings.assistant.showOpt", "Show")}</option>
                <option value="false">{localize("settings.assistant.hideOpt", "Hide")}</option>
              </select>
            </div>
          </div>

          <div className="settings-actions">
            <button className="settings-btn" onClick={handleSave} disabled={busy || !dirty}>
              {busy ? localize("settings.assistant.saving", "Saving...") : localize("settings.assistant.savePrefs", "Save Preferences")}
            </button>
            {dirty && (
              <button className="settings-btn" onClick={handleReset} disabled={busy}>
                {localize("settings.assistant.discard", "Discard")}
              </button>
            )}
            <button className="settings-btn" onClick={reload} disabled={busy}>
              <RefreshCw size={14} /> {localize("settings.assistant.reload", "Reload")}
            </button>
          </div>

          {msg && <p className="settings-msg">{msg}</p>}

          <p className="settings-hint">
            {localize("settings.assistant.defFilePrefix", "Assistants are defined in")} <code>{agentPaths.agents}/*.md</code> {localize("settings.assistant.defFileSuffix", "(frontmatter + system prompt). NinIDE applies the selected preset prompt per session.")}
          </p>
        </>
      )}
    </SectionShell>
  );
}

function scopeLabel(scope: string): string {
  switch (scope) {
    case "user":
      return localize("settings.scope.user", "User");
    case "local":
      return localize("settings.scope.local", "Local");
    case "repo":
    case "project":
      return localize("settings.scope.project", "Project");
    case "server":
      return localize("settings.scope.server", "Server");
    case "bundled":
    case "builtin":
      return localize("settings.scope.builtin", "Built-in");
    case "plugin":
      return localize("settings.scope.plugin", "Plugin");
    default:
      return scope;
  }
}

export { BillingPanel } from "@ninide/ui-billing";
export { AccountLinkingPanel } from "@ninide/ui-account";
export { WebhookSubscriptionPanel } from "@ninide/ui-account";
export { CreditPricingPanel } from "@ninide/ui-billing";
export { CreditReconciliationPanel } from "@ninide/ui-billing";
export { CreditWalletPanel } from "@ninide/ui-billing";
export { TenantMembersPanel } from "@ninide/ui-account";
export { ResourceCatalogPanel } from "@ninide/ui-mcp";
export { TenantPolicyPanel } from "@ninide/ui-account";
export { SessionManagementPanel } from "@ninide/ui-account";
export { TokenIntrospectionPanel } from "@ninide/ui-account";
export { GatewayHealthPanel } from "@ninide/ui-account";

export function MicrokernelSettingsPanel() {
  const [snap, setSnap] = useState<MicrokernelSnapshot | null>(null);
  const [expanded, setExpanded] = useState(false);

  const refresh = useCallback(() => {
    try { setSnap(microkernelSnapshot()); }
    catch { setSnap(null); }
  }, []);

  useEffect(() => {
    refresh();

    const t = setTimeout(refresh, 1200);
    return () => clearTimeout(t);
  }, [refresh]);

  if (!snap) {
    return (
      <SectionShell title="System Information" desc="Runtime microkernel status.">
        <p className="settings-hint">{localize("settings.microkernel.notMounted", "Failed to read kernel state (SlotCore is not mounted).")}</p>
        <div className="settings-actions">
          <button type="button" className="settings-btn" onClick={refresh} data-testid="microkernel-refresh">
            <RefreshCw size={14} /> {localize("settings.microkernel.reread", "Reload")}
          </button>
        </div>
      </SectionShell>
    );
  }

  const okPackages = snap.packages.length - snap.failedPackages;
  const populated = snap.slots.filter((s) => s.entries > 0).length;

  const shown = expanded ? snap.slots : snap.slots.slice(0, 8);

  return (
    <SectionShell title="System Information" desc="Runtime microkernel status and active extension slots.">
      <ul className="help-list" data-testid="microkernel-summary">
        <li>
          <Shield size={14} />
          <span>
            {localize("settings.microkernel.registeredSlotsPrefix", "Registered slots:")} <code data-testid="microkernel-slot-count">{snap.snapshotRows}</code>{" "}
            ({localize("settings.microkernel.populatedCount", "{0} implemented", populated)}
            {snap.emptySlots.length > 0 && (
              <>
                , <code data-testid="microkernel-empty-count">{snap.emptySlots.length}</code> {localize("settings.microkernel.emptySuffix", "unimplemented")}
              </>
            )})
          </span>
        </li>
        <li>
          <HardDrive size={14} />
          <span>
            {localize("settings.microkernel.builtinUiPacks", "Built-in UI packages assembled:")}{" "}
            <code data-testid="microkernel-ok-packages">{okPackages}</code>/
            <code>{snap.packages.length}</code>
            {snap.failedPackages === 0 ? (
              <span data-testid="microkernel-all-ok"> · {localize("settings.microkernel.allOk", "All succeeded")}</span>
            ) : (
              <span data-testid="microkernel-failed" style={{ color: "var(--wb-danger)" }}>
                {" "}· {localize("settings.microkernel.failedCount", "{0} failed", snap.failedPackages)}
              </span>
            )}
          </span>
        </li>
      </ul>

      {snap.failedPackages > 0 && (
        <ul className="help-list" data-testid="microkernel-failures">
          {snap.packages.filter((p) => !p.ok).map((p) => (
            <li key={p.pkg}>
              <span style={{ color: "var(--wb-danger)" }}>
                ✗ {p.pkg} — {p.error ?? localize("settings.microkernel.applyThrew", "apply() threw")}
              </span>
            </li>
          ))}
        </ul>
      )}

      <ul className="help-list" data-testid="microkernel-slots">
        {shown.map((slot) => (
          <li key={slot.name} data-slot={slot.name} data-entries={slot.entries}>
            <code>{slot.name}</code>
            <span className="settings-hint">
              {" "}
              {slot.kind}
              {slot.implicitRoot
                ? ` · ${localize("settings.microkernel.implicitRoot", "Kernel root slot (awaiting plugin replacement)")}`
                : slot.entries === 0
                  ? ` · ${localize("settings.microkernel.noImplementation", "No implementation")}`
                  : ` · ${slot.entries} · ${slot.registrants.join(", ")}`}
            </span>
          </li>
        ))}
      </ul>

      <div className="settings-actions">
        {snap.slots.length > shown.length && (
          <button
            type="button"
            className="settings-btn"
            onClick={() => setExpanded(true)}
            data-testid="microkernel-show-all"
          >
            {localize("settings.microkernel.expandAll", "Show all {0} slots", snap.snapshotRows)}
          </button>
        )}
        <button type="button" className="settings-btn" onClick={refresh} data-testid="microkernel-refresh">
          <RefreshCw size={14} /> {localize("settings.microkernel.reread", "Reload")}
        </button>
      </div>

      <p className="settings-hint">
        {localize("settings.microkernel.slotsFooterPrefix", "Slots are plugin extension points: registering a singleton slot replaces the built-in implementation; list slots append entries. See")} <code>docs/EXTENSION_POINTS.md</code>.
      </p>
    </SectionShell>
  );
}

export function PrivacySettingsPanel(): JSX.Element {
  return (
    <div className="settings-modal__section">
      <h3>Privacy</h3>
      <p>Privacy and telemetry are disabled. All activity remains local.</p>
    </div>
  );
}
