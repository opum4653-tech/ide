/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/electron-browser/localPty.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from "../../../../base/common/event.ts";
import { Disposable, toDisposable } from "../../../../base/common/lifecycle.ts";
import {
  ProcessPropertyType,
  type IProcessDataEvent,
  type IProcessProperty,
  type IProcessReadyEvent,
  type IShellLaunchConfig,
  type ITerminalChildProcess,
  type ITerminalLaunchError,
  type ITerminalProfile,
} from "../../../../platform/workspace/terminal/common/terminal.ts";

interface PreloadApi {
  invoke: (channel: string, payload?: unknown) => Promise<unknown>;
  events?: { on: (channel: string, cb: (payload: unknown) => void) => () => void };
}

function getPreloadApi(): PreloadApi | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { api?: PreloadApi }).api;
}

export async function detectLocalTerminalProfiles(): Promise<ITerminalProfile[]> {
  const api = getPreloadApi();
  if (!api?.invoke) {
    return [];
  }
  try {
    const result = await api.invoke("terminal:profiles");
    return Array.isArray(result) ? (result as ITerminalProfile[]) : [];
  } catch {
    return [];
  }
}

export class LocalPty extends Disposable implements ITerminalChildProcess {
  private _id = "";
  private _disposed = false;
  private _cols = 120;
  private _rows = 30;

  private readonly _onProcessData = this._register(new Emitter<IProcessDataEvent | string>());
  readonly onProcessData = this._onProcessData.event;

  private readonly _onProcessReady = this._register(new Emitter<IProcessReadyEvent>());
  readonly onProcessReady = this._onProcessReady.event;

  private readonly _onDidChangeProperty = this._register(new Emitter<IProcessProperty>());
  readonly onDidChangeProperty = this._onDidChangeProperty.event;

  private readonly _onProcessExit = this._register(new Emitter<number | undefined>());
  readonly onProcessExit = this._onProcessExit.event;

  constructor(
    private readonly _launchConfig: IShellLaunchConfig,
    cols = 120,
    rows = 30,
  ) {
    super();
    this._cols = cols;
    this._rows = rows;
  }

  get id(): string {
    return this._id;
  }

  async start(): Promise<ITerminalLaunchError | undefined> {
    const api = getPreloadApi();
    if (!api?.invoke) {
      return { message: "Electron IPC bridge is unavailable." };
    }
    try {
      let created: {
        id: string;
        pid: number;
        cwd: string;
        shell: string;
        profileName?: string;
        icon?: string;
        title?: string;
        exited?: boolean;
        exitCode?: number | null;
        buffer?: string;
      } | null = null;

      if (this._launchConfig.attachSessionId) {
        const attached = (await api.invoke("terminal:attachAgentPty", {
          id: this._launchConfig.attachSessionId,
        })) as {
          found?: boolean;
          id?: string;
          pid?: number;
          cwd?: string;
          shell?: string;
          title?: string;
          exited?: boolean;
          exitCode?: number | null;
          buffer?: string;
        } | null;
        if (attached?.found && attached.id) {
          created = {
            id: attached.id,
            pid: attached.pid ?? 0,
            cwd: attached.cwd ?? this._launchConfig.cwd ?? "",
            shell: attached.shell ?? this._launchConfig.executable ?? "powershell",
            profileName: attached.title ?? this._launchConfig.name,
            icon: this._launchConfig.icon,
            exited: attached.exited,
            exitCode: attached.exitCode,
            buffer: attached.buffer,
          };
        }
      }

      if (!created) {
        const argsList = Array.isArray(this._launchConfig.args)
          ? this._launchConfig.args
          : typeof this._launchConfig.args === "string"
            ? [this._launchConfig.args]
            : undefined;
        created = (await api.invoke("terminal:create", {
          cwd: this._launchConfig.cwd,
          cols: this._cols,
          rows: this._rows,
          shellPath: this._launchConfig.executable,
          args: argsList,
        })) as {
          id: string;
          pid: number;
          cwd: string;
          shell: string;
          profileName?: string;
          icon?: string;
        };
      }

      if (this._disposed) {
        if (!this._launchConfig.attachSessionId) {
          void api.invoke("terminal:kill", { id: created.id }).catch(() => undefined);
        }
        return undefined;
      }

      this._id = created.id;

      const offOutput = api.events?.on("terminal:output", (payload: unknown) => {
        const msg = (payload as { id?: string; data?: string }) ?? {};
        if (msg.id === this._id && msg.data) {
          this._onProcessData.fire(msg.data);
        }
      });
      const offExit = api.events?.on("terminal:exit", (payload: unknown) => {
        const msg = (payload as { id?: string; code?: number }) ?? {};
        if (msg.id === this._id) {
          this._onProcessExit.fire(msg.code);
        }
      });
      if (offOutput) this._register(toDisposable(offOutput));
      if (offExit) this._register(toDisposable(offExit));

      if (created.buffer) {
        this._onProcessData.fire(created.buffer);
      }

      this._onProcessReady.fire({
        pid: created.pid,
        cwd: created.cwd,
        shell: created.shell,
        profileName: created.profileName,
        icon: created.icon,
      });
      this._onDidChangeProperty.fire({
        type: ProcessPropertyType.InitialCwd,
        value: created.cwd,
      });
      this._onDidChangeProperty.fire({
        type: ProcessPropertyType.Cwd,
        value: created.cwd,
      });
      this._onDidChangeProperty.fire({
        type: ProcessPropertyType.Title,
        value: this._launchConfig.name || created.profileName || created.shell,
      });
      if (created.exited) {
        this._onProcessExit.fire(created.exitCode ?? 0);
      }
      return undefined;
    } catch (error) {
      return {
        message: error instanceof Error ? error.message.replace(/^Error:\s*/, "") : String(error),
      };
    }
  }

  input(data: string): void {
    if (!this._id || this._disposed) return;
    const api = getPreloadApi();
    void api?.invoke("terminal:input", { id: this._id, data }).catch(() => undefined);
  }

  resize(cols: number, rows: number): void {
    const nextCols = Math.max(1, Math.floor(cols));
    const nextRows = Math.max(1, Math.floor(rows));
    if (this._cols === nextCols && this._rows === nextRows && this._id) {
      return;
    }
    this._cols = nextCols;
    this._rows = nextRows;
    if (!this._id || this._disposed) return;
    const api = getPreloadApi();
    void api?.invoke("terminal:resize", { id: this._id, cols: nextCols, rows: nextRows }).catch(() => undefined);
  }

  shutdown(_immediate: boolean): void {
    if (this._disposed) return;
    this._disposed = true;
    if (this._id) {
      const api = getPreloadApi();
      void api?.invoke("terminal:kill", { id: this._id }).catch(() => undefined);
    }
  }

  override dispose(): void {
    this.shutdown(true);
    super.dispose();
  }
}
