/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/platform/terminal/common/capabilities/capabilities.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import type { Event } from "../../../../base/common/event.js";

export const enum TerminalCapability {
  CwdDetection,
  CommandDetection,
  BufferMarkDetection,
}

export interface ITerminalCommand {
  command: string;
  timestamp: number;
  exitCode?: number;
  cwd?: string;
}

export interface ICwdDetectionCapability {
  readonly type: TerminalCapability.CwdDetection;
  readonly onDidChangeCwd: Event<string>;
  readonly cwd: string;
  updateCwd(cwd: string): void;
}

export interface ICommandDetectionCapability {
  readonly type: TerminalCapability.CommandDetection;
  readonly onCommandStarted: Event<ITerminalCommand>;
  readonly onCommandFinished: Event<ITerminalCommand>;
  readonly commands: readonly ITerminalCommand[];
  handlePromptStart(): void;
  handleCommandStart(): void;
  handleCommandLine(commandLine: string): void;
  handleCommandExecuted(): void;
  handleCommandFinished(exitCode?: number): void;
}

export interface ITerminalCapabilityImplMap {
  [TerminalCapability.CwdDetection]: ICwdDetectionCapability;
  [TerminalCapability.CommandDetection]: ICommandDetectionCapability;
  [TerminalCapability.BufferMarkDetection]: { type: TerminalCapability.BufferMarkDetection };
}

export type AnyTerminalCapabilityChangeEvent = {
  [K in TerminalCapability]: { id: K; capability: ITerminalCapabilityImplMap[K] };
}[TerminalCapability];

export interface ITerminalCapabilityStore {
  readonly items: IterableIterator<TerminalCapability>;
  readonly onDidAddCapability: Event<AnyTerminalCapabilityChangeEvent>;
  readonly onDidRemoveCapability: Event<AnyTerminalCapabilityChangeEvent>;
  readonly onDidChangeCapabilities: Event<void>;
  get<T extends TerminalCapability>(capability: T): ITerminalCapabilityImplMap[T] | undefined;
  add<T extends TerminalCapability>(capability: T, impl: ITerminalCapabilityImplMap[T]): void;
  remove(capability: TerminalCapability): void;
  has(capability: TerminalCapability): boolean;
}
