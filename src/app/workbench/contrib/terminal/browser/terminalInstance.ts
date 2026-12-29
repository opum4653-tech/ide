/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminalInstance.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from "../../../../base/common/event.js";
import { Disposable, toDisposable } from "../../../../base/common/lifecycle.js";
import { TerminalCapabilityStore } from "../../../../platform/workspace/terminal/common/capabilities/terminalCapabilityStore.js";
import { TerminalCapability } from "../../../../platform/workspace/terminal/common/capabilities/capabilities.js";
import {
  ProcessPropertyType,
  TitleEventSource,
  type IShellLaunchConfig,
} from "../../../../platform/workspace/terminal/common/terminal.js";
import { TerminalDataBufferer } from "../../../../platform/workspace/terminal/common/terminalDataBuffering.js";
import { LocalPty } from "../electronBrowser/localPty.ts";
import type { ITerminalInstance, IXtermTerminal } from "./terminal.js";
import { XtermTerminal } from "./xterm/xtermTerminal.js";

let nextInstanceId = 1;

export class TerminalInstance extends Disposable implements ITerminalInstance {
  readonly instanceId: number;
  readonly domElement: HTMLElement;
  readonly capabilities: TerminalCapabilityStore;
  readonly shellLaunchConfig: IShellLaunchConfig;

  private readonly _pty: LocalPty;
  private readonly _xterm: XtermTerminal;
  private readonly _dataBufferer: TerminalDataBufferer;

  private _processId: number | undefined;
  private _title: string;
  private _titleSource: TitleEventSource = TitleEventSource.Process;
  private _cwd: string;
  private _icon: string;
  private _hasFocus = false;
  private _isDisposed = false;
  private _exitCode: number | undefined;
  private _isVisible = false;
  private _started = false;
  private _lineBuffer = "";

  private readonly _onDisposed = this._register(new Emitter<ITerminalInstance>());
  readonly onDisposed = this._onDisposed.event;

  private readonly _onTitleChanged = this._register(new Emitter<ITerminalInstance>());
  readonly onTitleChanged = this._onTitleChanged.event;

  private readonly _onDidFocus = this._register(new Emitter<ITerminalInstance>());
  readonly onDidFocus = this._onDidFocus.event;

  private readonly _onDidBlur = this._register(new Emitter<ITerminalInstance>());
  readonly onDidBlur = this._onDidBlur.event;

  private readonly _onExit = this._register(new Emitter<number | undefined>());
  readonly onExit = this._onExit.event;

  private readonly _onLineData = this._register(new Emitter<string>());
  readonly onLineData = this._onLineData.event;

  constructor(shellLaunchConfig: IShellLaunchConfig) {
    super();
    this.instanceId = nextInstanceId++;
    this.shellLaunchConfig = { ...shellLaunchConfig };
    this._cwd = shellLaunchConfig.cwd || "";
    this._title = shellLaunchConfig.name || shellLaunchConfig.executable || "Terminal";
    this._icon = shellLaunchConfig.icon || "terminal";

    this.domElement = document.createElement("div");
    this.domElement.className = "terminal-split-pane";

    this.capabilities = this._register(new TerminalCapabilityStore());
    this._pty = this._register(new LocalPty(this.shellLaunchConfig));

    this._xterm = this._register(
      new XtermTerminal({
        cols: 120,
        rows: 30,
        capabilities: this.capabilities,
        onData: (data) => this._pty.input(data),
        onResize: ({ cols, rows }) => this._pty.resize(cols, rows),
        onTitleChange: (title) => {
          if (title && this._titleSource !== TitleEventSource.Api) {
            this.rename(title, TitleEventSource.Sequence);
          }
        },
      }),
    );

    this._dataBufferer = this._register(
      new TerminalDataBufferer((_id, data) => {
        if (!this._isDisposed) {
          this._xterm.write(data);
        }
      }),
    );

    this._register(
      this._xterm.onDidFocus(() => {
        this._hasFocus = true;
        this._onDidFocus.fire(this);
      }),
    );
    this._register(
      this._xterm.onDidBlur(() => {
        this._hasFocus = false;
        this._onDidBlur.fire(this);
      }),
    );

    this._register(
      this._pty.onProcessReady((ready) => {
        this._processId = ready.pid;
        if (ready.cwd) this._cwd = ready.cwd;
        if (ready.icon) this._icon = ready.icon;
        if (!this.shellLaunchConfig.customTitle && ready.profileName) {
          this._title = ready.profileName;
        }
        this._onTitleChanged.fire(this);
      }),
    );

    this._register(
      this._pty.onDidChangeProperty((prop) => {
        if (prop.type === ProcessPropertyType.Cwd && typeof prop.value === "string") {
          this._cwd = prop.value;
          this._onTitleChanged.fire(this);
        } else if (prop.type === ProcessPropertyType.Title && typeof prop.value === "string") {
          if (this._titleSource !== TitleEventSource.Api) {
            this.rename(prop.value, TitleEventSource.Process);
          }
        }
      }),
    );

    this._register(
      this.capabilities.onDidAddCapability((ev) => {
        if (ev.id === TerminalCapability.CwdDetection) {
          this._register(
            ev.capability.onDidChangeCwd((nextCwd) => {
              this._cwd = nextCwd;
              this._onTitleChanged.fire(this);
            }),
          );
        }
      }),
    );

    this._register(
      this._dataBufferer.startBuffering(String(this.instanceId), this._pty.onProcessData, 5),
    );

    this._register(
      this._pty.onProcessData((payload) => {
        const chunk = typeof payload === "string" ? payload : payload.data;
        if (!chunk) return;
        this._lineBuffer += chunk;
        const lines = this._lineBuffer.split(/\r?\n/);
        this._lineBuffer = lines.pop() ?? "";
        for (const line of lines) {
          this._onLineData.fire(line);
        }
      }),
    );

    this._register(
      this._pty.onProcessExit((code) => {
        this._exitCode = code;
        this._xterm.write(`\r\n\x1b[2m[Process exited with code ${code ?? "?"}]\x1b[0m\r\n`);
        this._onExit.fire(code);
        this._onTitleChanged.fire(this);
      }),
    );

    // Right-click selection copy / paste behavior matching VS Code Windows defaults
    const onContextMenu = (ev: MouseEvent) => {
      ev.preventDefault();
      const selection = this._xterm.getSelection();
      if (selection) {
        void navigator.clipboard.writeText(selection).catch(() => undefined);
        this._xterm.raw.clearSelection();
      } else {
        void this._xterm.paste();
      }
    };
    this.domElement.addEventListener("contextmenu", onContextMenu);
    this._register(toDisposable(() => this.domElement.removeEventListener("contextmenu", onContextMenu)));
  }

  get processId(): number | undefined {
    return this._processId;
  }

  get title(): string {
    return this._title;
  }

  get cwd(): string {
    return this._cwd;
  }

  get icon(): string {
    return this._icon;
  }

  get hasFocus(): boolean {
    return this._hasFocus;
  }

  get isDisposed(): boolean {
    return this._isDisposed;
  }

  get exitCode(): number | undefined {
    return this._exitCode;
  }

  get xterm(): IXtermTerminal {
    return this._xterm;
  }

  attachToElement(container: HTMLElement): void {
    if (this._isDisposed) return;
    if (this.domElement.parentElement !== container) {
      container.appendChild(this.domElement);
    }
    this._xterm.attachToElement(this.domElement);
    if (!this._started) {
      this._started = true;
      void this._startProcess();
    }
  }

  private async _startProcess(): Promise<void> {
    if (this.shellLaunchConfig.replayTranscript && !this._isDisposed) {
      this._xterm.write(this.shellLaunchConfig.replayTranscript);
    }
    const err = await this._pty.start();
    if (err && !this._isDisposed) {
      this._xterm.write(`\r\n\x1b[31m${err.message}\x1b[0m\r\n`);
    } else if (this._isVisible && !this._isDisposed) {
      this._pty.resize(this._xterm.raw.cols, this._xterm.raw.rows);
    }
  }

  setVisible(visible: boolean): void {
    this._isVisible = visible;
    this.domElement.classList.toggle("hide", !visible);
    if (visible) {
      const dims = this._xterm.layout(this.domElement.clientWidth, this.domElement.clientHeight);
      if (dims) {
        this._pty.resize(dims.cols, dims.rows);
      }
      this._xterm.forceRedraw();
    }
  }

  focus(force?: boolean): void {
    if (this._isDisposed) return;
    if (force || !this._hasFocus) {
      this._xterm.focus();
    }
  }

  rename(title?: string, source: TitleEventSource = TitleEventSource.Api): void {
    const cleaned = title?.trim();
    if (!cleaned) return;
    if (source === TitleEventSource.Api) {
      this._titleSource = TitleEventSource.Api;
      this.shellLaunchConfig.customTitle = true;
    }
    if (cleaned !== this._title) {
      this._title = cleaned;
      this._onTitleChanged.fire(this);
    }
  }

  clearBuffer(): void {
    this._xterm.clearBuffer();
  }

  sendText(text: string, shouldExecute = false): void {
    if (this._isDisposed) return;
    this._pty.input(shouldExecute ? `${text}\r` : text);
  }

  layout(dimension: { width: number; height: number }): void {
    if (this._isDisposed) return;
    const dims = this._xterm.layout(dimension.width, dimension.height);
    if (dims) {
      this._pty.resize(dims.cols, dims.rows);
    }
  }

  override dispose(): void {
    if (this._isDisposed) return;
    this._isDisposed = true;
    this.domElement.remove();
    this._onDisposed.fire(this);
    super.dispose();
  }
}
