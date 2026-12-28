/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/platform/terminal/common/capabilities/terminalCapabilityStore.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from "../../../../../base/common/event.js";
import { Disposable } from "../../../../../base/common/lifecycle.js";
import {
  type AnyTerminalCapabilityChangeEvent,
  type ICommandDetectionCapability,
  type ICwdDetectionCapability,
  type ITerminalCapabilityImplMap,
  type ITerminalCapabilityStore,
  type ITerminalCommand,
  TerminalCapability,
} from "./capabilities.js";

export class CwdDetectionCapability extends Disposable implements ICwdDetectionCapability {
  readonly type = TerminalCapability.CwdDetection;
  private _cwd = "";
  private readonly _onDidChangeCwd = this._register(new Emitter<string>());
  readonly onDidChangeCwd = this._onDidChangeCwd.event;

  get cwd(): string {
    return this._cwd;
  }

  updateCwd(cwd: string): void {
    const cleaned = cwd.trim();
    if (!cleaned || cleaned === this._cwd) return;
    this._cwd = cleaned;
    this._onDidChangeCwd.fire(cleaned);
  }
}

export class CommandDetectionCapability extends Disposable implements ICommandDetectionCapability {
  readonly type = TerminalCapability.CommandDetection;
  private readonly _commands: ITerminalCommand[] = [];
  private _currentCommand: Partial<ITerminalCommand> | undefined;

  private readonly _onCommandStarted = this._register(new Emitter<ITerminalCommand>());
  readonly onCommandStarted = this._onCommandStarted.event;
  private readonly _onCommandFinished = this._register(new Emitter<ITerminalCommand>());
  readonly onCommandFinished = this._onCommandFinished.event;

  get commands(): readonly ITerminalCommand[] {
    return this._commands;
  }

  handlePromptStart(): void {
    this._currentCommand = undefined;
  }

  handleCommandStart(): void {
    this._currentCommand = { command: "", timestamp: Date.now() };
  }

  handleCommandLine(commandLine: string): void {
    if (!this._currentCommand) {
      this._currentCommand = { command: commandLine, timestamp: Date.now() };
    } else {
      this._currentCommand.command = commandLine;
    }
  }

  handleCommandExecuted(): void {
    if (!this._currentCommand) {
      this._currentCommand = { command: "", timestamp: Date.now() };
    }
    this._onCommandStarted.fire({
      command: this._currentCommand.command ?? "",
      timestamp: this._currentCommand.timestamp ?? Date.now(),
    });
  }

  handleCommandFinished(exitCode?: number): void {
    if (!this._currentCommand) return;
    const finished: ITerminalCommand = {
      command: this._currentCommand.command ?? "",
      timestamp: this._currentCommand.timestamp ?? Date.now(),
      exitCode,
    };
    this._commands.push(finished);
    if (this._commands.length > 200) {
      this._commands.shift();
    }
    this._currentCommand = undefined;
    this._onCommandFinished.fire(finished);
  }
}

export class TerminalCapabilityStore extends Disposable implements ITerminalCapabilityStore {
  private readonly _map = new Map<TerminalCapability, ITerminalCapabilityImplMap[TerminalCapability]>();

  private readonly _onDidAddCapability = this._register(new Emitter<AnyTerminalCapabilityChangeEvent>());
  get onDidAddCapability() {
    return this._onDidAddCapability.event;
  }

  private readonly _onDidRemoveCapability = this._register(new Emitter<AnyTerminalCapabilityChangeEvent>());
  get onDidRemoveCapability() {
    return this._onDidRemoveCapability.event;
  }

  get onDidChangeCapabilities(): Event<void> {
    return Event.map(
      Event.any(this._onDidAddCapability.event, this._onDidRemoveCapability.event),
      () => undefined,
      this._store,
    );
  }

  get items(): IterableIterator<TerminalCapability> {
    return this._map.keys();
  }

  add<T extends TerminalCapability>(capability: T, impl: ITerminalCapabilityImplMap[T]): void {
    this._map.set(capability, impl);
    this._onDidAddCapability.fire({ id: capability, capability: impl } as AnyTerminalCapabilityChangeEvent);
  }

  get<T extends TerminalCapability>(capability: T): ITerminalCapabilityImplMap[T] | undefined {
    return this._map.get(capability) as ITerminalCapabilityImplMap[T] | undefined;
  }

  remove(capability: TerminalCapability): void {
    const impl = this._map.get(capability);
    if (!impl) return;
    this._map.delete(capability);
    this._onDidRemoveCapability.fire({ id: capability, capability: impl } as AnyTerminalCapabilityChangeEvent);
  }

  has(capability: TerminalCapability): boolean {
    return this._map.has(capability);
  }
}
