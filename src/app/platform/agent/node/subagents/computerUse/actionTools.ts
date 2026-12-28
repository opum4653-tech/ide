/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import type {
  ComputerUseActionInput,
  ComputerUseHostPort,
  ComputerUseObservation,
} from "../../../common/contracts/computerUse";
import type { ComputerUseCapabilityProfile } from "./capability";
import {
  enforceComputerUseSafetyGate,
  formatUntrustedObservationDigest,
  isActionIdempotent,
} from "./safety";
import { saveComputerUseCheckpoint } from "./session";

export interface ComputerUseTrackerState {
  taskId: string;
  sessionId: string;
  goal: string;
  maxSteps?: number;
  stepIndex: number;
  lastObservation?: ComputerUseObservation;
  actionsPerformed: string[];
  observationsLog: string[];
  pendingApprovals: string[];
  completedSummary?: string;
  verificationSummary?: string;
  interruptedBy?: "user_takeover" | "emergency_stop" | "aborted";
}

function summarizeStateDiff(
  before: ComputerUseObservation | undefined,
  after: ComputerUseObservation,
): { changed: boolean; summary: string } {
  if (!before) {
    return { changed: true, summary: "Initial observation captured." };
  }
  const winChanged = (before.activeWindow?.hwnd ?? "") !== (after.activeWindow?.hwnd ?? "") ||
    (before.activeWindow?.title ?? "") !== (after.activeWindow?.title ?? "");
  const uiChanged = before.uiNodes.length !== after.uiNodes.length ||
    before.uiNodes.slice(0, 12).map((n) => `${n.name}:${n.valuePreview ?? ""}`).join("|") !==
    after.uiNodes.slice(0, 12).map((n) => `${n.name}:${n.valuePreview ?? ""}`).join("|");
  const screenChanged = Boolean(after.screenshot && !after.screenshot.unchangedSinceLast && before.screenshot?.hash !== after.screenshot.hash);

  const reasons: string[] = [];
  if (winChanged) reasons.push(`active window -> "${after.activeWindow?.title ?? "none"}"`);
  if (uiChanged) reasons.push(`UIA tree updated (${before.uiNodes.length} -> ${after.uiNodes.length} elements)`);
  if (screenChanged) reasons.push("screen pixels changed");

  return {
    changed: reasons.length > 0,
    summary: reasons.length > 0
      ? `Verified observable state change: ${reasons.join(", ")}.`
      : "No visual or UIA change detected after action; verify target focus/coordinates before retrying.",
  };
}

function buildObservationContent(
  header: string,
  obs: ComputerUseObservation,
  includeScreenshot: boolean,
): Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }> {
  const blocks: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }> = [
    {
      type: "text",
      text: `${header}\n${formatUntrustedObservationDigest(obs)}`,
    },
  ];
  if (includeScreenshot && obs.screenshot?.base64 && !obs.screenshot.unchangedSinceLast) {
    blocks.push({
      type: "image",
      data: obs.screenshot.base64,
      mimeType: obs.screenshot.mimeType,
    });
  }
  return blocks;
}

export function buildComputerUseAtomicTools(opts: {
  port: ComputerUseHostPort;
  capability: ComputerUseCapabilityProfile;
  tracker: ComputerUseTrackerState;
  signal: AbortSignal;
  onFinishSignal: () => void;
}): ToolDefinition[] {
  const { port, capability, tracker, signal, onFinishSignal } = opts;

  async function runVerifiedStep(action: ComputerUseActionInput, label: string) {
    if (signal.aborted) {
      tracker.interruptedBy = "aborted";
      throw new Error("Computer Use task aborted.");
    }
    if (typeof tracker.maxSteps === "number" && tracker.stepIndex >= tracker.maxSteps) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Step limit reached (${tracker.maxSteps} atomic actions). Do not execute more desktop actions. Call cuFinish now with the final outcome and verificationResult.`,
          },
        ],
        details: { ok: false, stepLimitReached: true, maxSteps: tracker.maxSteps },
      };
    }
    const intr = port.checkInterrupt();
    if (intr.interrupted) {
      tracker.interruptedBy = intr.reason;
      throw new Error(`Desktop control interrupted (${intr.reason}).`);
    }

    const safety = await enforceComputerUseSafetyGate(tracker.sessionId, action, tracker.lastObservation);
    if (!safety.allowed) {
      tracker.pendingApprovals.push(safety.reason ?? label);
      return {
        content: [{ type: "text" as const, text: `Action blocked by safety gate: ${safety.reason}` }],
        isError: true,
        details: { ok: false, blocked: true },
      };
    }

    tracker.stepIndex += 1;
    await saveComputerUseCheckpoint({
      taskId: tracker.taskId,
      sessionId: tracker.sessionId,
      goal: tracker.goal,
      stepIndex: tracker.stepIndex,
      status: "running",
      lastActionKind: action.kind,
      lastActionReason: "reason" in action ? action.reason : undefined,
      isLastActionIdempotent: isActionIdempotent(action),
      lastScreenHash: tracker.lastObservation?.screenshot?.hash,
      activeWindowTitle: tracker.lastObservation?.activeWindow?.title,
      updatedAt: Date.now(),
    });

    const before = tracker.lastObservation;
    const outcome = await port.executeAction(action);
    if (!outcome.ok) {
      if (outcome.interruptedBy) {
        tracker.interruptedBy = outcome.interruptedBy;
      }
      return {
        content: [{ type: "text" as const, text: `Action '${label}' failed: ${outcome.error ?? "unknown error"}` }],
        isError: true,
        details: { ...outcome, ok: false },
      };
    }

    tracker.actionsPerformed.push(`${label}${outcome.detail ? ` (${outcome.detail})` : ""}`);
    await new Promise((r) => setTimeout(r, 180));

    const after = await port.observe({
      includeScreenshot: capability.includeScreenshot,
      includeUiTree: capability.includeUiTree,
      includeOcr: capability.includeOcr,
      prevHash: before?.screenshot?.hash,
    });
    tracker.lastObservation = after;
    const diff = summarizeStateDiff(before, after);
    tracker.observationsLog.push(diff.summary);

    return {
      content: buildObservationContent(
        `Action '${label}' executed. ${diff.summary}`,
        after,
        capability.includeScreenshot,
      ),
      details: { ok: true, changed: diff.changed, stepIndex: tracker.stepIndex },
    };
  }

  return [
    {
      name: "cuObserve",
      label: "Observe desktop state",
      description: "Capture current screen, foreground/background windows, UIA element refs, and optional OCR fallback.",
      promptSnippet: "Observe current desktop window, UIA refs, and screen state.",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          windowTitle: { type: "string", description: "Optional window title to inspect UIA elements for" },
          includeOcr: { type: "boolean", description: "Run OCR text extraction on screenshot (for canvas/custom UI)" },
        },
      } as unknown as ToolDefinition["parameters"],
      execute: async (_id, params: Record<string, unknown>) => {
        if (signal.aborted) throw new Error("Computer Use task aborted.");
        const obs = await port.observe({
          includeScreenshot: capability.includeScreenshot,
          includeUiTree: capability.includeUiTree,
          includeOcr: params.includeOcr === true || capability.includeOcr,
          windowTitle: typeof params.windowTitle === "string" ? params.windowTitle : undefined,
          prevHash: tracker.lastObservation?.screenshot?.hash,
        });
        tracker.lastObservation = obs;
        return {
          content: buildObservationContent("Observed desktop state.", obs, capability.includeScreenshot),
          details: { ok: true, nodeCount: obs.uiNodes.length, windowCount: obs.windows.length },
        };
      },
    },
    {
      name: "cuUiaInvoke",
      label: "Invoke UI element",
      description: "Interact directly with a numbered Windows UIA control (`refId`, `name`, or `automationId`), optionally setting a text value without blind coordinates.",
      promptSnippet: "Interact with UIA element by refId/name/automationId.",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          refId: { type: "string" },
          name: { type: "string" },
          automationId: { type: "string" },
          value: { type: "string" },
          reason: { type: "string" },
        },
        required: ["reason"],
      } as unknown as ToolDefinition["parameters"],
      execute: async (_id, p: Record<string, unknown>) =>
        runVerifiedStep(
          {
            kind: "uiaInvoke",
            refId: typeof p.refId === "string" ? p.refId : undefined,
            name: typeof p.name === "string" ? p.name : undefined,
            automationId: typeof p.automationId === "string" ? p.automationId : undefined,
            value: typeof p.value === "string" ? p.value : undefined,
            reason: String(p.reason ?? "UIA invoke"),
          },
          `uiaInvoke(${String(p.refId ?? p.name ?? p.automationId ?? "target")})`,
        ),
    },
    {
      name: "cuClick",
      label: "Click desktop point",
      description: "Click screen coordinates (set normalized=true for 0..1000 image space, or false for DIP screen coordinates).",
      promptSnippet: "Click at target screen coordinates.",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          x: { type: "number" },
          y: { type: "number" },
          button: { type: "string", enum: ["left", "right", "middle"] },
          clickCount: { type: "number", enum: [1, 2] },
          normalized: { type: "boolean" },
          reason: { type: "string" },
        },
        required: ["x", "y", "reason"],
      } as unknown as ToolDefinition["parameters"],
      execute: async (_id, p: Record<string, unknown>) =>
        runVerifiedStep(
          {
            kind: "click",
            x: Number(p.x ?? 0),
            y: Number(p.y ?? 0),
            button: p.button === "right" || p.button === "middle" ? p.button : "left",
            clickCount: Number(p.clickCount) === 2 ? 2 : 1,
            normalized: p.normalized === true,
            reason: String(p.reason ?? "Click"),
          },
          `click(${Number(p.x)},${Number(p.y)})`,
        ),
    },
    {
      name: "cuType",
      label: "Type text",
      description: "Type Unicode text into the focused control using SendInput.",
      promptSnippet: "Type text into active desktop control.",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string" },
          pressEnter: { type: "boolean" },
          reason: { type: "string" },
        },
        required: ["text", "reason"],
      } as unknown as ToolDefinition["parameters"],
      execute: async (_id, p: Record<string, unknown>) =>
        runVerifiedStep(
          {
            kind: "type",
            text: String(p.text ?? ""),
            pressEnter: p.pressEnter === true,
            reason: String(p.reason ?? "Type text"),
          },
          `type(${String(p.text ?? "").length} chars)`,
        ),
    },
    {
      name: "cuKey",
      label: "Press keyboard shortcut",
      description: "Press one or more keys together (e.g. ['Ctrl', 'L'], ['Alt', 'Tab'], ['Enter']).",
      promptSnippet: "Press keyboard keys or shortcuts.",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          keys: { type: "array", items: { type: "string" } },
          reason: { type: "string" },
        },
        required: ["keys", "reason"],
      } as unknown as ToolDefinition["parameters"],
      execute: async (_id, p: Record<string, unknown>) => {
        const keys = Array.isArray(p.keys) ? p.keys.map(String) : [];
        return runVerifiedStep(
          { kind: "key", keys, reason: String(p.reason ?? "Key press") },
          `key(${keys.join("+")})`,
        );
      },
    },
    {
      name: "cuScroll",
      label: "Scroll desktop window",
      description: "Scroll vertically or horizontally at optional coordinates.",
      promptSnippet: "Scroll at target coordinates.",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          x: { type: "number" },
          y: { type: "number" },
          deltaY: { type: "number" },
          deltaX: { type: "number" },
          normalized: { type: "boolean" },
          reason: { type: "string" },
        },
        required: ["deltaY", "reason"],
      } as unknown as ToolDefinition["parameters"],
      execute: async (_id, p: Record<string, unknown>) =>
        runVerifiedStep(
          {
            kind: "scroll",
            x: typeof p.x === "number" ? p.x : undefined,
            y: typeof p.y === "number" ? p.y : undefined,
            deltaY: Number(p.deltaY ?? 0),
            deltaX: typeof p.deltaX === "number" ? p.deltaX : 0,
            normalized: p.normalized === true,
            reason: String(p.reason ?? "Scroll"),
          },
          `scroll(${Number(p.deltaY ?? 0)})`,
        ),
    },
    {
      name: "cuFocusWindow",
      label: "Launch or focus app/window",
      description: "Focus an open window by title/hwnd/processName or launch an application safely.",
      promptSnippet: "Focus or launch a desktop window/application.",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          hwnd: { type: "string" },
          title: { type: "string" },
          processName: { type: "string" },
          launchApp: { type: "string" },
          args: { type: "array", items: { type: "string" } },
          reason: { type: "string" },
        },
        required: ["reason"],
      } as unknown as ToolDefinition["parameters"],
      execute: async (_id, p: Record<string, unknown>) =>
        runVerifiedStep(
          {
            kind: "focusWindow",
            hwnd: typeof p.hwnd === "string" ? p.hwnd : undefined,
            title: typeof p.title === "string" ? p.title : undefined,
            processName: typeof p.processName === "string" ? p.processName : undefined,
            launchApp: typeof p.launchApp === "string" ? p.launchApp : undefined,
            args: Array.isArray(p.args) ? p.args.map(String) : undefined,
            reason: String(p.reason ?? "Focus window"),
          },
          `focusWindow(${String(p.launchApp ?? p.title ?? p.processName ?? p.hwnd ?? "window")})`,
        ),
    },
    {
      name: "cuFinish",
      label: "Finish Computer Use task",
      description: "Call once the desktop goal is verified complete (or confirmed blocked) with final verification summary.",
      promptSnippet: "Conclude Computer Use session with verification result.",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          outcome: { type: "string" },
          verificationResult: { type: "string" },
        },
        required: ["outcome", "verificationResult"],
      } as unknown as ToolDefinition["parameters"],
      execute: async (_id, p: Record<string, unknown>) => {
        tracker.completedSummary = String(p.outcome ?? "Completed");
        tracker.verificationSummary = String(p.verificationResult ?? "Verified");
        onFinishSignal();
        return {
          content: [{ type: "text", text: `Task finished: ${tracker.completedSummary}` }],
          details: { ok: true },
        };
      },
    },
  ];
}
