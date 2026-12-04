/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState, HostJobRecord } from "../../hostModules/core/stateShape";

export type HarnessSubagentEntry = {
  kind: "child";
  id: string;
  mode: "one-shot" | "continuable";
  activity: "running" | "inactive";
  label?: string;
  hasChildren: boolean;
};

export type HarnessJobView = {
  id: string;
  kind: string;
  label: string;
  sessionId?: string;
  status: "running" | "stopping" | "completed" | "killed" | "failed";
  startedAt: number;
  finishedAt?: number;
  detail?: string;
};

export type { HostJobRecord };

export interface SubagentHostRuntimeView {
  state: AgentHostState;
  piHome: () => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
}
