/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BrowserWindow } from "electron";
import {
  getMainPlatformHandlers,
  getMainWindowViaBridge,
  registerBeforeQuitViaBridge,
} from "./workerBridge";
import {
  classifyQuitTasks,
  formatQuitDialogBody,
  isBlockingDecision,
  shouldAbortTasksOnQuit,
  isBackgroundQuit,
  QUIT_DECISION_OPTIONS,
  type QuitDecision,
} from "./quitTaskPolicy";
import type { HarnessTaskSnapshot } from "./quitTaskPolicy";

export const quitGateState: {
  backgroundDraining: boolean;
  quitGateInstalled: boolean;
} = {
  backgroundDraining: false,
  quitGateInstalled: false,
};

export interface QuitGateDeps {
   
  listActiveTasks: () => HarnessTaskSnapshot[];
   
  killTask: (taskId: string) => Promise<void>;
   
  dispose: () => Promise<void>;

  getMainWindow?: () => BrowserWindow | null;
}

let quitInFlight = false;

let rearmPending = false;

/**
 * Register the ONE before-quit handler for the entire app.
 * Must be called before `installHostModules()` so that install-host-modules.ts
 * sees `quitGateInstalled = true` and skips its own basic handler.
 *
 * @param deps  Live dependencies (listActiveTasks / killTask / dispose / getMainWindow).
 */
export function installQuitGate(deps: QuitGateDeps): void {
  const { listActiveTasks, killTask, dispose, getMainWindow: getMainWindow_ } = deps;
  const getMainWindow = getMainWindow_ ?? (() => (getMainWindowViaBridge() as BrowserWindow | null) ?? null);

  const platform = getMainPlatformHandlers();
  if (!platform.onBeforeQuit) return;

  platform.onBeforeQuit(async (event) => {
     
    if (rearmPending) {
      rearmPending = false;
    }

    if (quitInFlight) {

      event?.preventDefault?.();
      return;
    }

    quitInFlight = true;

    try {
      const tasks = listActiveTasks();
      const policy = classifyQuitTasks(tasks);

      if (policy.kind === "proceed") {

        event?.preventDefault?.();
        try {
          await dispose();
        } catch (err) {
          console.error("[quit-gate] dispose failed:", err);
        }
        platform.exit?.(0);
        return;
      }

      event?.preventDefault?.();  
      const result = await showQuitDialog(policy.activeTasks);

      if (result.dismissed) {
        console.warn("[quit-gate] dialog dismissed — vetoing quit");
        vetoQuit();
        return;
      }

      const { decision } = result;

      if (isBlockingDecision(decision)) {
         
        vetoQuit();
        return;
      }

      if (isBackgroundQuit(decision)) {
         
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          win.close();
        }
         
        quitGateState.backgroundDraining = true;
        monitorTasksForBackgroundDrain(listActiveTasks, dispose, killTask);
        return;
      }

      if (shouldAbortTasksOnQuit(decision)) {
        const active = policy.activeTasks;
        console.log(`[quit-gate] force-quit: aborting ${active.length} active task(s)`);
        await Promise.allSettled(active.map((t) => killTask(t.id)));
      }

      try {
        await dispose();
      } catch (err) {
        console.error("[quit-gate] dispose failed:", err);
      }
      platform.exit?.(0);
    } finally {
      quitInFlight = false;
    }
  });
}

function vetoQuit(): void {
  rearmPending = true;

}

const DIALOG_TIMEOUT_MS = 30_000;

interface QuitDialogResult {
  decision: QuitDecision;
  dismissed: boolean;
}

async function showQuitDialog(
  activeTasks: ReadonlyArray<{ id: string; description: string; status: string }>,
): Promise<QuitDialogResult> {
  const body = formatQuitDialogBody(activeTasks as never);

  const DIALOG_BUTTONS = [
    "Force Quit (Stop Tasks)",
    "Keep Running in Background",
    "Cancel Quit",
  ] as const;
   
  const CANCEL_INDEX = 2;

  const platform = getMainPlatformHandlers();
  if (!platform.showMessageBox) {
    return { decision: QUIT_DECISION_OPTIONS.FORCE, dismissed: false };
  }
  const choice = await Promise.race<
    | { kind: "timeout" }
    | { kind: "result"; buttonIndex: number }
  >([
     
    new Promise<{ kind: "timeout" }>((resolve) =>
      setTimeout(() => resolve({ kind: "timeout" }), DIALOG_TIMEOUT_MS),
    ),

    platform.showMessageBox({
      type: "warning",
      title: "Tasks Running",
      message: body,
      buttons: [...DIALOG_BUTTONS],
      defaultId: CANCEL_INDEX,
      cancelId: CANCEL_INDEX,
    }).then((boxResult) => ({ kind: "result" as const, buttonIndex: boxResult.response })),
  ]);

  if (choice.kind === "timeout") {
    console.warn("[quit-gate] dialog timed out after 30s — vetoing quit");
    return { decision: QUIT_DECISION_OPTIONS.CANCEL, dismissed: true };
  }

  const { buttonIndex } = choice;
  if (buttonIndex === -1) {
     
    return { decision: QUIT_DECISION_OPTIONS.CANCEL, dismissed: true };
  }

  const decision: QuitDecision =
    buttonIndex === CANCEL_INDEX
      ? QUIT_DECISION_OPTIONS.CANCEL
      : buttonIndex === 0
        ? QUIT_DECISION_OPTIONS.FORCE
        : QUIT_DECISION_OPTIONS.BACKGROUND;

  return { decision, dismissed: false };
}

function monitorTasksForBackgroundDrain(
  listActiveTasks: () => HarnessTaskSnapshot[],
  dispose: () => Promise<void>,
  killTask: (id: string) => Promise<void>,
): void {
  const INTERVAL_MS = 1_000;

  const interval = setInterval(() => {
    const tasks = listActiveTasks();
    const active = tasks.filter(
      (t) => t.status === "running" || t.status === "stopping",
    );
    if (active.length === 0) {
      clearInterval(interval);
      quitGateState.backgroundDraining = false;
      console.log("[quit-gate] background tasks drained, initiating final quit");
      void dispose().then(() => getMainPlatformHandlers().exit?.(0));
    }
  }, INTERVAL_MS);

  registerBeforeQuitViaBridge(() => {
    clearInterval(interval);
    quitGateState.backgroundDraining = false;
  });
}

export function __resetQuitGateForTest(): void {
  quitInFlight = false;
  rearmPending = false;
  quitGateState.backgroundDraining = false;
}
