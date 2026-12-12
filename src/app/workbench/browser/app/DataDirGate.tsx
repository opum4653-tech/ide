/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy, useCallback, useEffect, useMemo, useState, type ComponentType } from "react";
import { localize } from "@app/nls";
import { APP_BRAND_NAME } from "@app/platform/app-version";
import { ModalShell } from "@app/ui-dialogs";

import {
  dataDirDescribe,
  dataDirReset,
  dataDirSet,
  relaunchApp,
  type DataDirDescription,
} from "@/lib/platform/dataDirClient";

import { useSlotComponent } from "./slotBridge";

const DataDirPrompt = lazy(() =>
  import("@app/ui-onboarding").then((m) => ({ default: m.DataDirPrompt })),
);

export interface DataDirGateProps {
  open: boolean;
  onClose(): void;
  onToast?(message: string): void;
}

export function DataDirGate({ open, onClose, onToast }: DataDirGateProps) {
  const [info, setInfo] = useState<DataDirDescription | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
   
  const [pendingPath, setPendingPath] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setPendingPath(null);
    dataDirDescribe()
      .then((described) => {
        if (!cancelled) setInfo(described);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const submit = useCallback(
    async (path: string) => {
      setBusy(true);
      setError(null);
      try {
        const result = await dataDirSet(path);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (!result.requiresRestart) {
          onToast?.(localize("dataDir.alreadyCurrent", "Already using this data directory; no restart required."));
          onClose();
          return;
        }
        setPendingPath(result.path);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setBusy(false);
      }
    },
    [onClose, onToast],
  );

  const applyNow = useCallback(async () => {
    try {
      await relaunchApp();
    } catch {
      onToast?.(localize("dataDir.restartFailed", "Restart failed. Please quit and reopen {0} manually.", APP_BRAND_NAME));
    }
  }, [onToast]);

  const useDefault = useCallback(async () => {
    setBusy(true);
    try {
      await dataDirReset();
      setPendingPath(info?.defaultPath ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }, [info?.defaultPath]);

  const Fallback = useMemo(
    () => DataDirPrompt as unknown as ComponentType<Record<string, unknown>>,
    [],
  );
  const Prompt = useSlotComponent<ComponentType<Record<string, unknown>>>(
    "onboarding.data-dir",
    Fallback,
  );

  if (!open) return null;

  if (pendingPath) {
    return (
      <ModalShell
        open={open}
        onClose={onClose}
        size="md"
        ariaLabel={localize("dataDir.updatedTitle", "Data Directory Updated")}
        className="data-dir-gate__card"
      >
        <div data-testid="data-dir-gate">
          <h2 className="data-dir-gate__title">{localize("dataDir.updatedTitle", "Data Directory Updated")}</h2>
          <p className="data-dir-gate__body">
            {localize("dataDir.newDirPrefix", "New directory:")} <code>{pendingPath}</code>
            <br />
            {localize("dataDir.restartHint", "Changing the directory requires restarting the application. Existing session data stays in the previous directory and will not be deleted.")}
          </p>
          <div className="data-dir-gate__actions">
            <button type="button" className="settings-btn" onClick={onClose} data-testid="data-dir-later">
              {localize("dataDir.restartLater", "Restart Later")}
            </button>
            <button
              type="button"
              className="settings-btn settings-btn--primary"
              onClick={applyNow}
              data-testid="data-dir-restart"
            >
              {localize("dataDir.restartNow", "Restart Now")}
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <div className="data-dir-gate" data-testid="data-dir-gate">
      <Prompt
        initialPath={info?.path}
        defaultPaths={info ? [info.defaultPath] : undefined}
        onSubmit={submit}
        onCancel={onClose}
        busy={busy || info === null}
        error={error ?? undefined}
        description={localize("dataDir.promptDescription", "Sessions, workspace files, and artifacts are stored here. Switching directories requires restarting {0}.", APP_BRAND_NAME)}
        confirmLabel={localize("dataDir.useThisDir", "Use This Directory")}
      />
      {info?.isOverridden && (
        <button
          type="button"
          className="data-dir-gate__reset"
          onClick={useDefault}
          data-testid="data-dir-use-default"
        >
          {localize("dataDir.restoreDefault", "Restore Default Directory")}
        </button>
      )}
    </div>
  );
}
