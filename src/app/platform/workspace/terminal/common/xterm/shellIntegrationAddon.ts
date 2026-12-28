/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/platform/terminal/common/xterm/shellIntegrationAddon.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import type { ITerminalAddon, Terminal } from "@xterm/xterm";
import { Emitter } from "../../../../../base/common/event.js";
import { Disposable } from "../../../../../base/common/lifecycle.js";
import { TerminalCapability, type ITerminalCapabilityStore } from "../capabilities/capabilities.js";
import { CommandDetectionCapability, CwdDetectionCapability } from "../capabilities/terminalCapabilityStore.js";
import { ShellIntegrationStatus } from "../terminal.js";

export const enum ShellIntegrationOscPs {
  FinalTerm = 133,
  VSCode = 633,
  SetCwd = 7,
  SetWindowsFriendlyCwd = 9,
}

export class ShellIntegrationAddon extends Disposable implements ITerminalAddon {
  private _status = ShellIntegrationStatus.Off;
  private readonly _onDidChangeStatus = this._register(new Emitter<ShellIntegrationStatus>());
  readonly onDidChangeStatus = this._onDidChangeStatus.event;

  private _cwdDetection?: CwdDetectionCapability;
  private _commandDetection?: CommandDetectionCapability;

  constructor(private readonly _capabilities: ITerminalCapabilityStore) {
    super();
  }

  get status(): ShellIntegrationStatus {
    return this._status;
  }

  activate(terminal: Terminal): void {
    const parser = terminal.parser;
    this._register(parser.registerOscHandler(ShellIntegrationOscPs.FinalTerm, (data) => this._handleFinalTermOsc(data)));
    this._register(parser.registerOscHandler(ShellIntegrationOscPs.VSCode, (data) => this._handleVSCodeOsc(data)));
    this._register(parser.registerOscHandler(ShellIntegrationOscPs.SetCwd, (data) => this._handleSetCwdOsc(data)));
    this._register(parser.registerOscHandler(ShellIntegrationOscPs.SetWindowsFriendlyCwd, (data) => this._handleSetWindowsCwdOsc(data)));
  }

  private _ensureCwdDetection(): CwdDetectionCapability {
    if (!this._cwdDetection) {
      this._cwdDetection = this._register(new CwdDetectionCapability());
      this._capabilities.add(TerminalCapability.CwdDetection, this._cwdDetection);
    }
    return this._cwdDetection;
  }

  private _ensureCommandDetection(): CommandDetectionCapability {
    if (!this._commandDetection) {
      this._commandDetection = this._register(new CommandDetectionCapability());
      this._capabilities.add(TerminalCapability.CommandDetection, this._commandDetection);
    }
    return this._commandDetection;
  }

  private _setStatus(status: ShellIntegrationStatus): void {
    if (this._status === status) return;
    this._status = status;
    this._onDidChangeStatus.fire(status);
  }

  private _handleFinalTermOsc(data: string): boolean {
    if (this._status === ShellIntegrationStatus.Off) {
      this._setStatus(ShellIntegrationStatus.FinalTerm);
    }
    return this._handleCommandSequence(data);
  }

  private _handleVSCodeOsc(data: string): boolean {
    this._setStatus(ShellIntegrationStatus.VSCode);
    const [command, ...args] = data.split(";");
    if (command === "P" && args.length > 0) {
      const joined = args.join(";");
      if (joined.startsWith("Cwd=")) {
        this._ensureCwdDetection().updateCwd(joined.slice(4));
        return true;
      }
      return true;
    }
    if (command === "E" && args.length > 0) {
      this._ensureCommandDetection().handleCommandLine(args.join(";"));
      return true;
    }
    return this._handleCommandSequence(data);
  }

  private _handleCommandSequence(data: string): boolean {
    const [type, ...args] = data.split(";");
    const capability = this._ensureCommandDetection();
    switch (type) {
      case "A":
        capability.handlePromptStart();
        return true;
      case "B":
        capability.handleCommandStart();
        return true;
      case "C":
        capability.handleCommandExecuted();
        return true;
      case "D": {
        const exitCode = args.length > 0 ? Number.parseInt(args[0], 10) : undefined;
        capability.handleCommandFinished(Number.isNaN(exitCode) ? undefined : exitCode);
        return true;
      }
      default:
        return false;
    }
  }

  private _handleSetCwdOsc(data: string): boolean {
    try {
      const url = new URL(data);
      const pathname = decodeURIComponent(url.pathname).replace(/^\/([a-zA-Z]:)/, "$1");
      if (pathname) {
        this._ensureCwdDetection().updateCwd(pathname);
      }
    } catch {
      if (data.trim()) {
        this._ensureCwdDetection().updateCwd(data.trim());
      }
    }
    return true;
  }

  private _handleSetWindowsCwdOsc(data: string): boolean {
    const [sub, payload] = data.split(";");
    if (sub === "9" && payload) {
      this._ensureCwdDetection().updateCwd(payload);
      return true;
    }
    return false;
  }
}
