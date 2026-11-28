import { BrowserWindow, ipcMain } from "electron";
import type { ElectronHostProcess } from "./host-process";

export interface RustPromptParams {
  sessionId: string;
  workspaceRoot: string;
  prompt: string;
  apiKey?: string;
}

export interface RustInlineParams {
  sessionId: string;
  workspaceRoot: string;
  filePath: string;
  prefix: string;
  suffix: string;
  apiKey?: string;
}

export class RustAgentBridge {
  constructor(private readonly host: ElectronHostProcess) {
    this.host.inner.onNotification((method, params) => {
      if (method === "agent.event") {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) {
            win.webContents.send("rust-agent:event", params);
            win.webContents.send("agent:event", params);
          }
        }
      }
    });
  }

  async prompt(params: RustPromptParams): Promise<unknown> {
    return this.host.inner.call("agent.prompt", params);
  }

  async abort(sessionId: string): Promise<unknown> {
    return this.host.inner.call("agent.abort", { sessionId });
  }

  async approve(sessionId: string, requestId: string, decision: string): Promise<unknown> {
    return this.host.inner.call("agent.approve", {
      sessionId,
      response: { request_id: requestId, decision },
    });
  }

  async rewind(sessionId: string, snapshotId: string): Promise<unknown> {
    return this.host.inner.call("agent.rewind", { sessionId, snapshotId });
  }

  async inline(params: RustInlineParams): Promise<unknown> {
    return this.host.inner.call("agent.inline", params);
  }
}

let activeRustAgentBridge: RustAgentBridge | null = null;

export function attachHostCoreAgent(host: ElectronHostProcess): RustAgentBridge {
  if (activeRustAgentBridge) {
    return activeRustAgentBridge;
  }
  const bridge = new RustAgentBridge(host);
  activeRustAgentBridge = bridge;

  ipcMain.handle("rust-agent:prompt", (_event, params: RustPromptParams) => bridge.prompt(params));
  ipcMain.handle("rust-agent:abort", (_event, sessionId: string) => bridge.abort(sessionId));
  ipcMain.handle(
    "rust-agent:approve",
    (_event, sessionId: string, requestId: string, decision: string) =>
      bridge.approve(sessionId, requestId, decision),
  );
  ipcMain.handle("rust-agent:rewind", (_event, sessionId: string, snapshotId: string) =>
    bridge.rewind(sessionId, snapshotId),
  );
  ipcMain.handle("rust-agent:inline", (_event, params: RustInlineParams) =>
    bridge.inline(params),
  );

  return bridge;
}

export function getRustAgentBridge(): RustAgentBridge | null {
  return activeRustAgentBridge;
}
