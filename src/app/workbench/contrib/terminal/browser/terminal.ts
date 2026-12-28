/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminal.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import type { Terminal as RawXtermTerminal } from "@xterm/xterm";
import type { Event } from "../../../../base/common/event.js";
import type { IDisposable } from "../../../../base/common/lifecycle.js";
import type { ITerminalCapabilityStore } from "../../../../platform/workspace/terminal/common/capabilities/capabilities.js";
import type {
  IShellLaunchConfig,
  ITerminalProfile,
  ShellIntegrationStatus,
  TitleEventSource,
} from "../../../../platform/workspace/terminal/common/terminal.js";

export const enum Direction {
  Left = 0,
  Right = 1,
  Up = 2,
  Down = 3,
}

export const enum TerminalConnectionState {
  Connecting,
  Connected,
}

export interface IXtermTerminal extends IDisposable {
  readonly raw: RawXtermTerminal;
  readonly shellIntegrationStatus: ShellIntegrationStatus;
  readonly onDidChangeShellIntegrationStatus: Event<ShellIntegrationStatus>;
  readonly onDidFocus: Event<void>;
  readonly onDidBlur: Event<void>;
  attachToElement(container: HTMLElement): void;
  focus(): void;
  clearBuffer(): void;
  write(data: string): void;
  paste(): Promise<void>;
  findNext(term: string, options?: { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean }): boolean;
  findPrevious(term: string, options?: { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean }): boolean;
  clearSearchDecorations(): void;
  refreshThemeAndFonts(): void;
  forceRedraw(): void;
  layout(width: number, height: number): { cols: number; rows: number } | undefined;
  getSelection(): string;
  getBufferText(maxLines?: number): string;
}

export interface ITerminalInstance extends IDisposable {
  readonly instanceId: number;
  readonly processId: number | undefined;
  readonly title: string;
  readonly cwd: string;
  readonly icon: string;
  readonly hasFocus: boolean;
  readonly isDisposed: boolean;
  readonly exitCode: number | undefined;
  readonly domElement: HTMLElement;
  readonly xterm: IXtermTerminal | undefined;
  readonly capabilities: ITerminalCapabilityStore;
  readonly shellLaunchConfig: IShellLaunchConfig;

  readonly onDisposed: Event<ITerminalInstance>;
  readonly onTitleChanged: Event<ITerminalInstance>;
  readonly onDidFocus: Event<ITerminalInstance>;
  readonly onDidBlur: Event<ITerminalInstance>;
  readonly onExit: Event<number | undefined>;
  readonly onLineData: Event<string>;

  attachToElement(container: HTMLElement): void;
  setVisible(visible: boolean): void;
  focus(force?: boolean): void;
  rename(title?: string, source?: TitleEventSource): void;
  clearBuffer(): void;
  sendText(text: string, shouldExecute?: boolean): void;
  layout(dimension: { width: number; height: number }): void;
  dispose(reason?: unknown): void;
}

export interface ITerminalGroup extends IDisposable {
  activeInstance: ITerminalInstance | undefined;
  readonly terminalInstances: readonly ITerminalInstance[];
  readonly onDisposed: Event<ITerminalGroup>;
  readonly onDidChangeActiveInstance: Event<ITerminalInstance | undefined>;
  readonly onInstancesChanged: Event<void>;
  attachToElement(element: HTMLElement): void;
  split(shellLaunchConfig: IShellLaunchConfig): ITerminalInstance;
  addInstance(instance: ITerminalInstance): void;
  removeInstance(instance: ITerminalInstance): void;
  setActiveInstanceByIndex(index: number): void;
  setVisible(visible: boolean): void;
  focusPreviousPane(): void;
  focusNextPane(): void;
  layout(width: number, height: number): void;
}

export interface ICreateTerminalOptions {
  config?: IShellLaunchConfig;
  cwd?: string;
}

export interface ITerminalService extends IDisposable {
  readonly groups: readonly ITerminalGroup[];
  readonly instances: readonly ITerminalInstance[];
  readonly activeGroup: ITerminalGroup | undefined;
  readonly activeInstance: ITerminalInstance | undefined;
  readonly availableProfiles: readonly ITerminalProfile[];
  readonly onDidChangeGroups: Event<void>;
  readonly onDidChangeActiveGroup: Event<ITerminalGroup | undefined>;
  readonly onDidChangeInstances: Event<void>;
  readonly onDidChangeActiveInstance: Event<ITerminalInstance | undefined>;
  readonly onDidChangeAvailableProfiles: Event<readonly ITerminalProfile[]>;
  readonly onDidDisposeInstance: Event<ITerminalInstance>;

  refreshAvailableProfiles(cwd?: string): Promise<readonly ITerminalProfile[]>;
  createTerminal(options?: ICreateTerminalOptions): Promise<ITerminalInstance>;
  splitInstance(instance: ITerminalInstance, shellLaunchConfig?: IShellLaunchConfig): Promise<ITerminalInstance>;
  setActiveGroupByIndex(index: number): void;
  setActiveInstance(instance: ITerminalInstance): void;
  getActiveOrCreateInstance(cwd?: string): Promise<ITerminalInstance>;
  safeDisposeTerminalInstance(instance: ITerminalInstance): void;
  setContainers(panelContainer: HTMLElement, terminalContainer: HTMLElement): void;
}
