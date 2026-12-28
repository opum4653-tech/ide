/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { screen } from "electron";
import type {
  ComputerUseActionInput,
  ComputerUseActionOutcome,
  ComputerUseBounds,
  ComputerUseHostPort,
  ComputerUseObservation,
  ComputerUseOcrLine,
  ComputerUseOverlayUpdate,
  ComputerUseUiNode,
  ComputerUseWindowSummary,
} from "../../../../platform/agent/common/contracts/computerUse";
import { captureDesktopScreenshot, getDisplaySnapshotList } from "./captureService";
import { disposeCursorOverlay, updateCursorOverlay } from "./cursorOverlay";
import { dipToPhysicalPoint, physicalBoundsToDip, resolveScreenDipPoint } from "./dpiMapper";
import {
  disposeFloatingMenuOverlay,
  setFloatingMenuStopHandler,
  updateFloatingMenuOverlay,
} from "./floatingMenuWindow";
import { ComputerUseInterruptMonitor } from "./interruptMonitor";
import { disposeWindowsStaHelper, getWindowsStaHelper } from "./windowsHelper";

const interruptMonitor = new ComputerUseInterruptMonitor();
setFloatingMenuStopHandler(() => {
  interruptMonitor.triggerStop("emergency_stop");
  void updateFloatingMenuOverlay({ visible: true, status: "stopped", label: "Stopped" }).catch(() => undefined);
});

function normalizePhysicalNodes(
  rawNodes: readonly Record<string, unknown>[],
  displayScaleFactor: number,
): ComputerUseUiNode[] {
  const factor = displayScaleFactor || 1;
  return rawNodes.map((n) => {
    const rawBounds = (n.bounds ?? { x: 0, y: 0, width: 1, height: 1 }) as ComputerUseBounds;
    return {
      refId: String(n.refId ?? ""),
      name: String(n.name ?? ""),
      controlType: String(n.controlType ?? "Control"),
      ...(typeof n.automationId === "string" && n.automationId ? { automationId: n.automationId } : {}),
      ...(typeof n.className === "string" && n.className ? { className: n.className } : {}),
      bounds: {
        x: Math.round(rawBounds.x / factor),
        y: Math.round(rawBounds.y / factor),
        width: Math.max(1, Math.round(rawBounds.width / factor)),
        height: Math.max(1, Math.round(rawBounds.height / factor)),
      },
      isEnabled: Boolean(n.isEnabled),
      isOffscreen: Boolean(n.isOffscreen),
      isPassword: Boolean(n.isPassword),
      ...(typeof n.valuePreview === "string" && n.valuePreview ? { valuePreview: n.valuePreview } : {}),
      patterns: Array.isArray(n.patterns) ? n.patterns.map(String) : [],
    };
  });
}

function normalizeWindows(rawWindows: readonly Record<string, unknown>[], scaleFactor: number): ComputerUseWindowSummary[] {
  const factor = scaleFactor || 1;
  return rawWindows.map((w) => {
    const b = (w.bounds ?? { x: 0, y: 0, width: 100, height: 100 }) as ComputerUseBounds;
    return {
      hwnd: String(w.hwnd ?? ""),
      title: String(w.title ?? ""),
      ...(typeof w.processName === "string" && w.processName ? { processName: w.processName } : {}),
      ...(typeof w.pid === "number" ? { pid: w.pid } : {}),
      bounds: physicalBoundsToDip(b, {
        id: "0",
        label: "Primary",
        bounds: b,
        workArea: b,
        scaleFactor: factor,
        isPrimary: true,
      }),
      isMinimized: Boolean(w.isMinimized),
      isForeground: Boolean(w.isForeground),
      isHung: Boolean(w.isHung),
    };
  });
}

export function createElectronComputerUseHostPort(): ComputerUseHostPort {
  return {
    isSupported: () => process.platform === "win32",

    checkInterrupt: () => interruptMonitor.check(),
    clearInterrupt: async () => {
      interruptMonitor.clear();
    },
    pauseMonitoring: async () => {
      interruptMonitor.pauseMonitoring();
    },

    setOverlayState: async (update: ComputerUseOverlayUpdate) => {
      await Promise.all([
        updateCursorOverlay(update),
        updateFloatingMenuOverlay(update),
      ]);
    },

    observe: async (options = {}): Promise<ComputerUseObservation> => {
      interruptMonitor.startMonitoring();
      const { primary, all } = getDisplaySnapshotList();
      let uiNodes: ComputerUseUiNode[] = [];
      let windows: ComputerUseWindowSummary[] = [];

      if (process.platform === "win32" && options.includeUiTree !== false) {
        try {
          const inspected = await getWindowsStaHelper().sendCommand("inspectUi", {
            includeUiTree: true,
            windowTitle: options.windowTitle ?? "",
          });
          if (Array.isArray(inspected.uiNodes)) {
            uiNodes = normalizePhysicalNodes(inspected.uiNodes as Record<string, unknown>[], primary.scaleFactor);
          }
          if (Array.isArray(inspected.windows)) {
            windows = normalizeWindows(inspected.windows as Record<string, unknown>[], primary.scaleFactor);
          }
        } catch {
          // UIA failures are non-fatal; vision & OCR fallback still operate cleanly.
        }
      }

      const passwordRegions = uiNodes.filter((n) => n.isPassword).map((n) => n.bounds);
      const wantScreenshot = options.includeScreenshot !== false;
      const wantOcr = process.platform === "win32" && Boolean(options.includeOcr);
      let shotResult: Awaited<ReturnType<typeof captureDesktopScreenshot>> | undefined;
      if (wantScreenshot || wantOcr) {
        try {
          shotResult = await captureDesktopScreenshot({
            passwordRegions,
            prevHash: options.prevHash,
          });
        } catch {
          shotResult = undefined;
        }
      }

      let ocrLines: ComputerUseOcrLine[] | undefined;
      if (wantOcr && shotResult?.screenshot?.base64) {
        try {
          const ocrRes = await getWindowsStaHelper().sendCommand("ocrBase64", {
            base64: shotResult.screenshot.base64,
          });
          if (Array.isArray(ocrRes.ocrLines)) {
            ocrLines = ocrRes.ocrLines as ComputerUseOcrLine[];
          }
        } catch {
          ocrLines = undefined;
        }
      }

      const cursorPos = screen.getCursorScreenPoint();
      const activeWindow = windows.find((w) => w.isForeground) ?? null;

      return {
        capturedAt: Date.now(),
        display: shotResult?.display ?? primary,
        displays: shotResult?.displays ?? all,
        cursorPosition: cursorPos,
        activeWindow,
        windows,
        uiNodes,
        passwordRedactedCount: shotResult?.passwordRedactedCount ?? passwordRegions.length,
        ...(ocrLines ? { ocrLines } : {}),
        ...(wantScreenshot && shotResult?.screenshot ? { screenshot: shotResult.screenshot } : {}),
      };
    },

    executeAction: async (action: ComputerUseActionInput): Promise<ComputerUseActionOutcome> => {
      const intr = interruptMonitor.check();
      if (intr.interrupted) {
        await updateCursorOverlay({ visible: true, status: intr.reason === "user_takeover" ? "paused_user" : "stopped" }).catch(() => undefined);
        return { ok: false, interruptedBy: intr.reason, error: `Interrupted by ${intr.reason}` };
      }

      if (action.kind === "wait") {
        const ms = Math.max(50, Math.min(10_000, action.durationMs));
        await new Promise((r) => setTimeout(r, ms));
        return { ok: true, detail: `Waited ${ms}ms` };
      }

      if (action.kind === "observe") {
        return { ok: true, detail: "Observe via observe() port" };
      }

      const { all } = getDisplaySnapshotList();
      const helper = getWindowsStaHelper();

      if (action.kind === "click" || action.kind === "move") {
        const dip = resolveScreenDipPoint(all, action);
        const phys = dipToPhysicalPoint(all, dip.x, dip.y);
        interruptMonitor.noteAgentCursorMove(dip.x, dip.y);
        await updateCursorOverlay({
          visible: true,
          x: dip.x,
          y: dip.y,
          label: action.reason ?? (action.kind === "click" ? "Click" : "Move"),
          status: "acting",
        }).catch(() => undefined);
        const out = await helper.sendCommand(action.kind, {
          x: phys.x,
          y: phys.y,
          ...(action.kind === "click" ? { button: action.button ?? "left", clickCount: action.clickCount ?? 1 } : {}),
        });
        return {
          ok: Boolean(out.ok),
          appliedPosition: dip,
          ...(out.error ? { error: String(out.error) } : {}),
        };
      }

      if (action.kind === "drag") {
        const fromDip = resolveScreenDipPoint(all, { x: action.fromX, y: action.fromY, normalized: action.normalized, displayId: action.displayId });
        const toDip = resolveScreenDipPoint(all, { x: action.toX, y: action.toY, normalized: action.normalized, displayId: action.displayId });
        const fromPhys = dipToPhysicalPoint(all, fromDip.x, fromDip.y);
        const toPhys = dipToPhysicalPoint(all, toDip.x, toDip.y);
        interruptMonitor.noteAgentCursorMove(toDip.x, toDip.y, 450);
        await updateCursorOverlay({ visible: true, x: toDip.x, y: toDip.y, label: action.reason, status: "acting" }).catch(() => undefined);
        const out = await helper.sendCommand("drag", { fromX: fromPhys.x, fromY: fromPhys.y, toX: toPhys.x, toY: toPhys.y });
        return { ok: Boolean(out.ok), appliedPosition: toDip, ...(out.error ? { error: String(out.error) } : {}) };
      }

      if (action.kind === "scroll") {
        const fallback = screen.getCursorScreenPoint();
        const dip = resolveScreenDipPoint(all, {
          x: action.x ?? fallback.x,
          y: action.y ?? fallback.y,
          normalized: action.normalized,
        });
        const phys = dipToPhysicalPoint(all, dip.x, dip.y);
        interruptMonitor.noteAgentCursorMove(dip.x, dip.y);
        const out = await helper.sendCommand("scroll", { x: phys.x, y: phys.y, deltaY: action.deltaY, deltaX: action.deltaX ?? 0 });
        return { ok: Boolean(out.ok), appliedPosition: dip, ...(out.error ? { error: String(out.error) } : {}) };
      }

      if (action.kind === "type") {
        const out = await helper.sendCommand("type", { text: action.text, pressEnter: action.pressEnter === true });
        return { ok: Boolean(out.ok), ...(out.error ? { error: String(out.error) } : {}) };
      }

      if (action.kind === "key") {
        const out = await helper.sendCommand("key", { keys: action.keys });
        return { ok: Boolean(out.ok), ...(out.error ? { error: String(out.error) } : {}) };
      }

      if (action.kind === "uiaInvoke") {
        const out = await helper.sendCommand("uiaInvoke", {
          refId: action.refId,
          name: action.name,
          automationId: action.automationId,
          value: action.value,
        });
        return {
          ok: Boolean(out.ok),
          ...(out.detail ? { detail: String(out.detail) } : {}),
          ...(out.error ? { error: String(out.error) } : {}),
        };
      }

      if (action.kind === "focusWindow") {
        const out = await helper.sendCommand("focusWindow", {
          hwnd: action.hwnd,
          title: action.title,
          processName: action.processName,
          launchApp: action.launchApp,
          args: action.args,
        });
        return {
          ok: Boolean(out.ok),
          ...(out.detail ? { detail: String(out.detail) } : {}),
          ...(out.error ? { error: String(out.error) } : {}),
        };
      }

      return { ok: false, error: "Unsupported computer-use action kind" };
    },
  };
}

export async function dispatchComputerUseHostAction(
  op: string,
  payload: Record<string, unknown> = {},
): Promise<unknown> {
  const port = createElectronComputerUseHostPort();
  switch (op) {
    case "isSupported":
      return port.isSupported();
    case "observe":
      return port.observe(payload as Parameters<ComputerUseHostPort["observe"]>[0]);
    case "executeAction":
      return port.executeAction(payload as ComputerUseActionInput);
    case "setOverlayState":
      await port.setOverlayState(payload as unknown as ComputerUseOverlayUpdate);
      return { ok: true };
    case "checkInterrupt":
      return port.checkInterrupt();
    case "clearInterrupt":
      await port.clearInterrupt();
      return { ok: true };
    case "pauseMonitoring":
      await port.pauseMonitoring?.();
      return { ok: true };
    default:
      throw new Error(`Unsupported computerUseAction op: ${op}`);
  }
}

export function disposeComputerUseHostEngine(): void {
  setFloatingMenuStopHandler(null);
  interruptMonitor.dispose();
  disposeFloatingMenuOverlay();
  disposeCursorOverlay();
  disposeWindowsStaHelper();
}
