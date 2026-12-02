/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrowserWindow, ipcMain } from "electron";
import type { ElectronHostProcess } from "./hostProcess";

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

export interface RustSecretSetParams {
  ref: string;
  value: string;
  label?: string;
}

export interface RustSecretGetParams {
  ref: string;
}

export interface RustSecretDeleteParams {
  ref: string;
}

export interface RustSessionSearchParams {
  query: string;
  limit?: number;
}

export interface RustSessionMessageParams {
  sessionId: string;
  lineNo: number;
}

export interface RustWorkspacePathParams {
  path: string;
}

export interface RustAuditAppendParams {
  kind: string;
  outcome: string;
  action: string;
  subject?: string;
  tenant_id?: string;
  resource?: string;
  reason?: string;
  code?: string;
  provider?: string;
  target?: string;
}

export interface RustAuditTailParams {
  limit?: number;
}

export interface RustSetRootParams {
  workspaceRoot?: string;
  sessionRoot?: string;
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

  async setSecret(params: RustSecretSetParams): Promise<unknown> {
    return this.host.inner.call("secrets.set", params);
  }

  async getSecret(params: RustSecretGetParams): Promise<unknown> {
    return this.host.inner.call("secrets.get", params);
  }

  async deleteSecret(params: RustSecretDeleteParams): Promise<unknown> {
    return this.host.inner.call("secrets.delete", params);
  }

  async listSecrets(): Promise<unknown> {
    return this.host.inner.call("secrets.list", {});
  }

  async searchSession(params: RustSessionSearchParams): Promise<unknown> {
    return this.host.inner.call("session.search", params);
  }

  async getSessionMessage(params: RustSessionMessageParams): Promise<unknown> {
    return this.host.inner.call("session.message", params);
  }

  async resolveWorkspace(params: RustWorkspacePathParams): Promise<unknown> {
    return this.host.inner.call("workspace.resolve", params);
  }

  async checkWorkspace(params: RustWorkspacePathParams): Promise<unknown> {
    return this.host.inner.call("workspace.check", params);
  }

  async listIgnored(): Promise<unknown> {
    return this.host.inner.call("workspace.listIgnored", {});
  }

  async routeModel(params: unknown): Promise<unknown> {
    return this.host.inner.call("model.route", params);
  }

  async evaluatePermissions(params: unknown): Promise<unknown> {
    return this.host.inner.call("permissions.evaluate", params);
  }

  async readPermissionRules(): Promise<unknown> {
    return this.host.inner.call("permissions.readRules", {});
  }

  async writePermissionRules(rules: unknown[]): Promise<unknown> {
    return this.host.inner.call("permissions.writeRules", { rules });
  }

  async readPermissionMode(): Promise<unknown> {
    return this.host.inner.call("permissions.readMode", {});
  }

  async writePermissionMode(mode: string): Promise<unknown> {
    return this.host.inner.call("permissions.writeMode", { mode });
  }

  async appendAudit(params: RustAuditAppendParams): Promise<unknown> {
    return this.host.inner.call("audit.append", params);
  }

  async tailAudit(params: RustAuditTailParams): Promise<unknown> {
    return this.host.inner.call("audit.tail", params);
  }

  async setWorkspaceRoot(workspaceRoot: string): Promise<unknown> {
    return this.host.inner.call("workspace.setRoot", { workspaceRoot });
  }

  async setSessionRoot(sessionRoot: string): Promise<unknown> {
    return this.host.inner.call("session.setRoot", { sessionRoot });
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
  ipcMain.handle("rust-agent:abort", (_event, { sessionId }: { sessionId: string }) => bridge.abort(sessionId));
  ipcMain.handle(
    "rust-agent:approve",
    (_event, { sessionId, requestId, decision }: { sessionId: string; requestId: string; decision: string }) =>
      bridge.approve(sessionId, requestId, decision),
  );
  ipcMain.handle("rust-agent:rewind", (_event, { sessionId, snapshotId }: { sessionId: string; snapshotId: string }) =>
    bridge.rewind(sessionId, snapshotId),
  );
  ipcMain.handle("rust-agent:inline", (_event, params: RustInlineParams) =>
    bridge.inline(params),
  );

  ipcMain.handle("rust-secrets:set", (_event, params: RustSecretSetParams) => bridge.setSecret(params));
  ipcMain.handle("rust-secrets:get", (_event, params: RustSecretGetParams) => bridge.getSecret(params));
  ipcMain.handle("rust-secrets:delete", (_event, params: RustSecretDeleteParams) => bridge.deleteSecret(params));
  ipcMain.handle("rust-secrets:list", () => bridge.listSecrets());

  ipcMain.handle("rust-session:search", (_event, params: RustSessionSearchParams) => bridge.searchSession(params));
  ipcMain.handle("rust-session:message", (_event, params: RustSessionMessageParams) => bridge.getSessionMessage(params));

  ipcMain.handle("rust-workspace:resolve", (_event, params: RustWorkspacePathParams) => bridge.resolveWorkspace(params));
  ipcMain.handle("rust-workspace:check", (_event, params: RustWorkspacePathParams) => bridge.checkWorkspace(params));
  ipcMain.handle("rust-workspace:list-ignored", () => bridge.listIgnored());

  ipcMain.handle("rust-model:route", (_event, params: unknown) => bridge.routeModel(params));
  ipcMain.handle("rust-permissions:evaluate", (_event, params: unknown) => bridge.evaluatePermissions(params));
  ipcMain.handle("rust-permissions:read-rules", () => bridge.readPermissionRules());
  ipcMain.handle("rust-permissions:write-rules", (_event, { rules }: { rules: unknown[] }) => bridge.writePermissionRules(rules));
  ipcMain.handle("rust-permissions:read-mode", () => bridge.readPermissionMode());
  ipcMain.handle("rust-permissions:write-mode", (_event, { mode }: { mode: string }) => bridge.writePermissionMode(mode));

  ipcMain.handle("rust-audit:append", (_event, params: RustAuditAppendParams) => bridge.appendAudit(params));
  ipcMain.handle("rust-audit:tail", (_event, params: RustAuditTailParams) => bridge.tailAudit(params));

  ipcMain.handle("rust-workspace:set-root", (_event, { workspaceRoot }: { workspaceRoot: string }) => bridge.setWorkspaceRoot(workspaceRoot));
  ipcMain.handle("rust-session:set-root", (_event, { sessionRoot }: { sessionRoot: string }) => bridge.setSessionRoot(sessionRoot));

  return bridge;
}

export function getRustAgentBridge(): RustAgentBridge | null {
  return activeRustAgentBridge;
}
