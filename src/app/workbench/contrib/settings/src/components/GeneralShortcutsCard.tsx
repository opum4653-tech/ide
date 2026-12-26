/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Folder, HardDrive, RefreshCw, Trash2 } from "lucide-react";
import { localize } from "@app/nls";
import { useLocale } from "@app/locale/client";
import { useAgentPaths } from "@app/shared/useAgentPaths";
import { confirm, invoke } from "@app/platform/electronApi";
import { Button, Skeleton } from "@app/primitives";
import { setToast } from "@app/state/toastStore";
export function GeneralDataDrawer({
  onOpenDataDirPicker,
}: {
  onOpenDataDirPicker?: () => void;
}) {
  const { t } = useLocale();
  const agentPaths = useAgentPaths();
  const [dataDir, setDataDir] = useState<{ path: string; isOverridden: boolean } | null>(null);
  const [busy, setBusy] = useState<"backup" | "restore" | null>(null);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [pendingRestart, setPendingRestart] = useState(false);

  useEffect(() => {
    invoke<{ path: string; isOverridden: boolean }>("host:data-dir", undefined)
      .then((described) => setDataDir({ path: described.path, isOverridden: described.isOverridden }))
      .catch(() => setDataDir(null));
  }, []);

  const handleClearSessions = async () => {
    if (
      !(await confirm(
        localize(
          "settings.data.clearSessionsConfirm",
          "Clear local session cache? This only affects sidebar display; pi history under {0}/ will not be deleted.",
          agentPaths.sessions,
        ),
        { tone: "warning", confirmLabel: localize("settings.data.clearAction", "Clear") },
      ))
    ) {
      return;
    }
    await invoke("agent:session-metadata-clear");
    setToast(
      localize(
        "settings.data.clearSessionsToast",
        "Cleared local session cache; the session list will reload on next refresh.",
      ),
    );
  };

  const handleBackup = async () => {
    setBusy("backup");
    try {
      const result = await invoke<{ path: string; schemaVersion: number }>(
        "storage:backup-create",
        undefined,
      );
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
    if (!(await confirm(t("settings.backup.confirmRestore"), { tone: "warning", confirmLabel: t("settings.backup.restore") }))) {
      return;
    }
    setBusy("restore");
    try {
      const result = await invoke<{ ok: true; requiresRestart: boolean }>(
        "storage:backup-restore",
        { backupPath },
      );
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
    <div className="settings-inline-drawer" data-testid="general-data-drawer">
      <div className="settings-group__meta-row">
        <span className="settings-group__meta-label">
          <HardDrive size={14} /> {localize("settings.data.dataDir", "Data Directory")}
        </span>
        <span className="settings-group__meta-value">
          {dataDir ? (
            <code title={dataDir.path}>
              {dataDir.path}
              {dataDir.isOverridden ? localize("settings.data.overriddenSuffix", " (custom)") : ""}
            </code>
          ) : (
            <Skeleton width={160} height={13} borderRadius={4} />
          )}
        </span>
      </div>

      <div className="settings-group__meta-row">
        <span className="settings-group__meta-label">
          <Folder size={14} /> {localize("settings.data.ninsorAgentDataDir", "Pi Data Directory")}
        </span>
        <span className="settings-group__meta-value">
          <code>{agentPaths.home}</code>
        </span>
      </div>

      {agentPaths.resolved && agentPaths.ninsorAgentAgentDir && agentPaths.ninsorAgentAgentDir !== agentPaths.home ? (
        <div className="settings-group__meta-row">
          <span className="settings-group__meta-label">
            <Folder size={14} /> {localize("settings.data.ninsorAgentEngineActualDir", "Pi Engine Actual Directory")}
          </span>
          <span className="settings-group__meta-value">
            <code className="settings-code--warn">{agentPaths.ninsorAgentAgentDir}</code>
          </span>
        </div>
      ) : null}

      <div className="settings-actions">
        {onOpenDataDirPicker && (
          <Button size="sm" variant="secondary" leadingIcon={<Folder size={12} />} onClick={onOpenDataDirPicker}>
            {localize("settings.data.changeDataDir", "Change Data Directory")}
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<RefreshCw size={12} className={busy === "backup" ? "spin" : undefined} />}
          onClick={handleBackup}
          disabled={busy !== null}
        >
          {busy === "backup" ? t("settings.backup.backingUp") : t("settings.backup.create")}
        </Button>
        <Button
          size="sm"
          variant="danger"
          onClick={handleRestore}
          disabled={busy !== null || !lastBackup}
        >
          {busy === "restore" ? t("settings.backup.restoring") : t("settings.backup.restoreThis")}
        </Button>
        <Button
          size="sm"
          variant="danger"
          leadingIcon={<Trash2 size={12} />}
          onClick={handleClearSessions}
        >
          {localize("settings.data.clearSessionCache", "Clear Local Session Cache")}
        </Button>
      </div>
      {lastBackup && <p className="settings-hint"><code>{lastBackup}</code></p>}
      {pendingRestart && <p className="settings-hint">{t("settings.backup.readyAfterRestart")}</p>}
    </div>
  );
}
