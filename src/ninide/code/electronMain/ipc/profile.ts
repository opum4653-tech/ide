/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";

import { confirmDangerousAction } from "./nativeConfirm";
import {
  absolutePath,
  recordValue,
  requiredString,
} from "./validation";
import type { AgentHostIpcDeps } from "./agentHostDeps";

export function registerProfileIpc(deps: AgentHostIpcDeps): void {
  const { agentHost } = deps;

  ipcMain.handle("agent:profile-packages", () => agentHost.profilePackages());
  ipcMain.handle("agent:profile-install", async (_e, args: unknown) => {
    const input = recordValue(args, "profile install payload");
    const source = input.source !== undefined
      ? requiredString(input.source, "source")
      : absolutePath(input.sourcePath, "sourcePath");

    await confirmDangerousAction({
      window: deps.getWindow(),
      title: "安装 profile 包",
      message: "应用请求安装一个 profile 包(将执行其中的代码)",
      detail: `来源:${source}\n请确认来源可信。`,
      confirmLabel: "允许安装",
    });
    return agentHost.installProfileBundle(source);
  });
  ipcMain.handle("agent:profile-install-default-pi", async (_e, args: unknown) => {
    const input = recordValue(args, "profile install default pi payload") as { force?: unknown } | Record<string, unknown>;
    const force = (input as { force?: unknown }).force === true;
    return agentHost.installDefaultPiPackages({ force });
  });
  ipcMain.handle("agent:profile-remove", async (_e, args: unknown) => {
    const input = recordValue(args, "profile remove payload");
    await agentHost.removeProfileBundle(requiredString(input.name, "name"));
    return { ok: true };
  });
}
