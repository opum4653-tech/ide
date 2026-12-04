/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { BrowserAgentState, BrowserAgentStep } from "./types";

export function createInitialAgentState(): BrowserAgentState {
  return {
    active: false,
    paused: false,
    userTakeover: false,
    status: "Idle",
    action: "",
    steps: [],
  };
}

export function beginAgentStepState(
  prev: BrowserAgentState,
  tool: string,
  label: string,
  tabId?: string,
  coords?: { x: number; y: number; clickPulse?: number },
): BrowserAgentState {
  const step: BrowserAgentStep = {
    id: randomUUID(),
    tool,
    label,
    status: "running",
    timestamp: new Date().toISOString(),
  };
  return {
    ...prev,
    active: true,
    status: label,
    action: tool,
    tabId,
    ...(coords ? { x: coords.x, y: coords.y, clickPulse: coords.clickPulse } : {}),
    steps: [...prev.steps, step].slice(-30),
  };
}

export function updateAgentCursorState(
  prev: BrowserAgentState,
  tool: string,
  label: string,
  tabId: string,
  coords: { x: number; y: number; clickPulse?: number },
): BrowserAgentState {
  return {
    ...prev,
    status: label,
    tabId,
    x: coords.x,
    y: coords.y,
    ...(coords.clickPulse !== undefined ? { clickPulse: coords.clickPulse } : {}),
    steps: prev.steps.map((s, idx) =>
      idx === prev.steps.length - 1 && s.tool === tool ? { ...s, label } : s,
    ),
  };
}

export function completeAgentStepState(prev: BrowserAgentState, tool: string, ok: boolean): BrowserAgentState {
  return {
    ...prev,
    steps: prev.steps.map((s, idx) =>
      idx === prev.steps.length - 1 && s.tool === tool
        ? { ...s, status: ok ? ("completed" as const) : ("error" as const) }
        : s,
    ),
  };
}

export function startSubagentState(label: string, tabId: string): BrowserAgentState {
  return {
    active: true,
    paused: false,
    userTakeover: false,
    status: label,
    action: "browserAgent",
    tabId,
    steps: [],
  };
}

export function endSubagentState(prev: BrowserAgentState, statusText: string): BrowserAgentState {
  return {
    ...prev,
    active: false,
    paused: false,
    userTakeover: false,
    pauseReason: undefined,
    x: undefined,
    y: undefined,
    status: statusText,
    action: "",
  };
}

export function pauseAgentState(prev: BrowserAgentState, reason: string): BrowserAgentState {
  return {
    ...prev,
    paused: true,
    userTakeover: true,
    pauseReason: reason,
    status: "Paused",
  };
}

export function resumeAgentState(prev: BrowserAgentState): BrowserAgentState {
  return {
    ...prev,
    paused: false,
    userTakeover: false,
    pauseReason: undefined,
    status: "Resumed",
  };
}
