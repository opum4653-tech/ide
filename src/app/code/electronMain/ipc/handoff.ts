/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ProxyChannel } from "../../../base/parts/ipc/common/ipc";
import {
  detectExternalAgentHandoffs,
  type DetectedAgentHandoff,
} from "../host/agent/handoff/detector";
import {
  executeExternalHandoff,
  type ExecuteExternalHandoffRequest,
  type ExecuteExternalHandoffResult,
} from "../host/agent/handoff/importer";
import { registerIpcChannel } from "./channelRouter";

let handoffChannelRegistered = false;

export function registerHandoffIpcChannel(resolveCwd: () => string): void {
  if (handoffChannelRegistered) return;
  handoffChannelRegistered = true;

  registerIpcChannel(
    "handoff",
    ProxyChannel.fromService({
      async detect(arg?: { cwd?: string }): Promise<DetectedAgentHandoff[]> {
        return detectExternalAgentHandoffs({
          cwd: typeof arg?.cwd === "string" && arg.cwd.trim() ? arg.cwd : resolveCwd(),
        });
      },
      async execute(arg: ExecuteExternalHandoffRequest): Promise<ExecuteExternalHandoffResult> {
        if (!arg || typeof arg !== "object" || !arg.handoff) {
          throw new Error("Invalid handoff import request.");
        }
        return executeExternalHandoff(arg);
      },
    }),
  );
}
