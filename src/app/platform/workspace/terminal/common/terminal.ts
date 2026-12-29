/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/platform/terminal/common/terminal.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import type { Event } from "../../../../base/common/event.js";
import type { IDisposable } from "../../../../base/common/lifecycle.js";
import type { SingleOrMany } from "../../../../base/common/types.js";

export enum TitleEventSource {
  /** From the API or the rename command that overrides any other type */
  Api,
  /** From the process name property */
  Process,
  /** From the VT sequence */
  Sequence,
  /** Config changed */
  Config,
}

export const enum ProcessPropertyType {
  Cwd = "cwd",
  InitialCwd = "initialCwd",
  FixedDimensions = "fixedDimensions",
  Title = "title",
  ShellType = "shellType",
  HasChildProcesses = "hasChildProcesses",
  OverrideDimensions = "overrideDimensions",
}

export interface IFixedTerminalDimensions {
  cols?: number;
  rows?: number;
}

export interface ITerminalDimensions {
  cols: number;
  rows: number;
}

export type ITerminalDimensionsOverride = Readonly<ITerminalDimensions>;

export const enum WindowsShellType {
  CommandPrompt = "cmd",
  PowerShell = "pwsh",
  Wsl = "wsl",
  GitBash = "gitbash",
}

export const enum PosixShellType {
  Bash = "bash",
  Fish = "fish",
  Sh = "sh",
  Csh = "csh",
  Ksh = "ksh",
  Zsh = "zsh",
}

export const enum GeneralShellType {
  PowerShell = "pwsh",
  Python = "python",
  Julia = "julia",
  NuShell = "nu",
  Node = "node",
}

export type TerminalShellType = WindowsShellType | PosixShellType | GeneralShellType | undefined;

export interface IProcessPropertyMap {
  [ProcessPropertyType.Cwd]: string;
  [ProcessPropertyType.InitialCwd]: string;
  [ProcessPropertyType.FixedDimensions]: IFixedTerminalDimensions;
  [ProcessPropertyType.Title]: string;
  [ProcessPropertyType.ShellType]: TerminalShellType;
  [ProcessPropertyType.HasChildProcesses]: boolean;
  [ProcessPropertyType.OverrideDimensions]: ITerminalDimensionsOverride | undefined;
}

export interface IProcessProperty<T extends ProcessPropertyType = ProcessPropertyType> {
  type: T;
  value: IProcessPropertyMap[T];
}

export interface IShellLaunchConfig {
  name?: string;
  executable?: string;
  args?: string[] | string;
  cwd?: string;
  env?: Record<string, string | null | undefined>;
  icon?: string;
  color?: string;
  customTitle?: boolean;
  hideFromUser?: boolean;
  isFeatureTerminal?: boolean;
  attachSessionId?: string;
  replayTranscript?: string;
}

export enum TerminalLocation {
  Panel = 1,
  Editor = 2,
}

export interface IProcessReadyEvent {
  pid: number;
  cwd: string;
  shell: string;
  profileName?: string;
  icon?: string;
}

export interface IProcessDataEvent {
  data: string;
  trackCommit?: boolean;
}

export interface ITerminalLaunchError {
  message: string;
  code?: number;
}

export interface ITerminalProfile {
  profileName: string;
  path: string;
  isDefault: boolean;
  args?: SingleOrMany<string>;
  icon?: string;
  color?: string;
}

export interface ITerminalChildProcess extends IDisposable {
  readonly id: string;
  readonly onProcessData: Event<IProcessDataEvent | string>;
  readonly onProcessReady: Event<IProcessReadyEvent>;
  readonly onDidChangeProperty: Event<IProcessProperty>;
  readonly onProcessExit: Event<number | undefined>;
  start(): Promise<ITerminalLaunchError | undefined>;
  shutdown(immediate: boolean): void;
  input(data: string): void;
  resize(cols: number, rows: number): void;
}

export const enum ShellIntegrationStatus {
  Off,
  VSCode,
  FinalTerm,
}

export enum TerminalExitReason {
  Unknown = 0,
  Shutdown = 1,
  Process = 2,
  User = 3,
  Extension = 4,
}
