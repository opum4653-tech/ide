/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminalService.ts &
 *  terminalGroupService.ts at 3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from "../../../../base/common/event.js";
import { Disposable, DisposableMap } from "../../../../base/common/lifecycle.js";
import type {
  IShellLaunchConfig,
  ITerminalProfile,
} from "../../../../platform/workspace/terminal/common/terminal.js";
import { detectLocalTerminalProfiles } from "../electronBrowser/localPty.ts";
import { TerminalGroup } from "./terminalGroup.js";
import { TerminalInstance } from "./terminalInstance.js";
import type {
  ICreateTerminalOptions,
  ITerminalGroup,
  ITerminalInstance,
  ITerminalService,
} from "./terminal.js";

export class TerminalService extends Disposable implements ITerminalService {
  private readonly _groups: ITerminalGroup[] = [];
  private readonly _groupDisposables = this._register(new DisposableMap<ITerminalGroup>());
  private _activeGroupIndex = -1;
  private _availableProfiles: ITerminalProfile[] = [];
  private _terminalContainer?: HTMLElement;
  private _defaultCwd?: string;
  private _pendingCommandInvocation?: {
    ptySessionId?: string;
    command?: string;
    cwd?: string;
    output?: string;
    exitCode?: number;
    language?: string;
    title?: string;
  };

  private readonly _onDidRequestCommandInvocation = this._register(
    new Emitter<{
      ptySessionId?: string;
      command?: string;
      cwd?: string;
      output?: string;
      exitCode?: number;
      language?: string;
      title?: string;
    }>(),
  );
  readonly onDidRequestCommandInvocation = this._onDidRequestCommandInvocation.event;

  private readonly _onDidChangeGroups = this._register(new Emitter<void>());
  readonly onDidChangeGroups = this._onDidChangeGroups.event;

  private readonly _onDidChangeActiveGroup = this._register(
    new Emitter<ITerminalGroup | undefined>(),
  );
  readonly onDidChangeActiveGroup = this._onDidChangeActiveGroup.event;

  private readonly _onDidChangeInstances = this._register(new Emitter<void>());
  readonly onDidChangeInstances = this._onDidChangeInstances.event;

  private readonly _onDidChangeActiveInstance = this._register(
    new Emitter<ITerminalInstance | undefined>(),
  );
  readonly onDidChangeActiveInstance = this._onDidChangeActiveInstance.event;

  private readonly _onDidChangeAvailableProfiles = this._register(
    new Emitter<readonly ITerminalProfile[]>(),
  );
  readonly onDidChangeAvailableProfiles = this._onDidChangeAvailableProfiles.event;

  private readonly _onDidDisposeInstance = this._register(new Emitter<ITerminalInstance>());
  readonly onDidDisposeInstance = this._onDidDisposeInstance.event;

  get groups(): readonly ITerminalGroup[] {
    return this._groups;
  }

  get instances(): readonly ITerminalInstance[] {
    return this._groups.flatMap((g) => g.terminalInstances);
  }

  get activeGroup(): ITerminalGroup | undefined {
    if (this._activeGroupIndex < 0 || this._activeGroupIndex >= this._groups.length) {
      return undefined;
    }
    return this._groups[this._activeGroupIndex];
  }

  get activeInstance(): ITerminalInstance | undefined {
    return this.activeGroup?.activeInstance;
  }

  get availableProfiles(): readonly ITerminalProfile[] {
    return this._availableProfiles;
  }

  setDefaultCwd(cwd?: string): void {
    this._defaultCwd = cwd;
  }

  async refreshAvailableProfiles(): Promise<readonly ITerminalProfile[]> {
    const profiles = await detectLocalTerminalProfiles();
    this._availableProfiles = profiles;
    this._onDidChangeAvailableProfiles.fire(profiles);
    return profiles;
  }

  setContainers(_panelContainer: HTMLElement, terminalContainer: HTMLElement): void {
    this._terminalContainer = terminalContainer;
    for (let i = 0; i < this._groups.length; i++) {
      const group = this._groups[i];
      group.attachToElement(terminalContainer);
      group.setVisible(i === this._activeGroupIndex);
    }
  }

  async createTerminal(options?: ICreateTerminalOptions): Promise<ITerminalInstance> {
    if (this._availableProfiles.length === 0) {
      await this.refreshAvailableProfiles();
    }
    const defaultProfile =
      this._availableProfiles.find((p) => p.isDefault) ?? this._availableProfiles[0];
    const cwd = options?.cwd ?? options?.config?.cwd ?? this._defaultCwd;
    const launchConfig: IShellLaunchConfig = {
      name: defaultProfile?.profileName,
      executable: defaultProfile?.path,
      args: defaultProfile?.args,
      icon: defaultProfile?.icon,
      ...options?.config,
      cwd,
    };

    const instance = new TerminalInstance(launchConfig);
    const group = new TerminalGroup(instance);
    this._addGroup(group);
    return instance;
  }

  async splitInstance(
    instance: ITerminalInstance,
    shellLaunchConfig?: IShellLaunchConfig,
  ): Promise<ITerminalInstance> {
    const group = this._getGroupForInstance(instance);
    if (!group) {
      return this.createTerminal({ config: shellLaunchConfig, cwd: instance.cwd });
    }
    const defaultProfile =
      this._availableProfiles.find((p) => p.isDefault) ?? this._availableProfiles[0];
    const child = group.split({
      name: defaultProfile?.profileName,
      executable: defaultProfile?.path,
      args: defaultProfile?.args,
      icon: defaultProfile?.icon,
      ...shellLaunchConfig,
      cwd: shellLaunchConfig?.cwd ?? instance.cwd ?? this._defaultCwd,
    });
    const groupIndex = this._groups.indexOf(group);
    if (groupIndex >= 0) {
      this.setActiveGroupByIndex(groupIndex);
    }
    group.activeInstance = child;
    this._onDidChangeInstances.fire();
    this._onDidChangeActiveInstance.fire(child);
    return child;
  }

  setActiveGroupByIndex(index: number): void {
    if (index < 0 || index >= this._groups.length) return;
    if (this._activeGroupIndex === index) {
      this.activeGroup?.setVisible(true);
      this.activeGroup?.activeInstance?.focus();
      return;
    }
    this._activeGroupIndex = index;
    this._groups.forEach((g, i) => g.setVisible(i === index));
    const group = this._groups[index];
    this._onDidChangeActiveGroup.fire(group);
    this._onDidChangeActiveInstance.fire(group.activeInstance);
    group.activeInstance?.focus();
  }

  setActiveInstance(instance: ITerminalInstance): void {
    const group = this._getGroupForInstance(instance);
    if (!group) return;
    const groupIdx = this._groups.indexOf(group);
    this._activeGroupIndex = groupIdx;
    this._groups.forEach((g, i) => g.setVisible(i === groupIdx));
    group.activeInstance = instance;
    this._onDidChangeActiveGroup.fire(group);
    this._onDidChangeActiveInstance.fire(instance);
  }

  queueCommandInvocation(req: {
    ptySessionId?: string;
    command?: string;
    cwd?: string;
    output?: string;
    exitCode?: number;
    language?: string;
    title?: string;
  }): void {
    this._pendingCommandInvocation = req;
    this._onDidRequestCommandInvocation.fire(req);
  }

  consumePendingCommandInvocation() {
    const pending = this._pendingCommandInvocation;
    this._pendingCommandInvocation = undefined;
    return pending;
  }

  async openCommandInvocation(req: {
    ptySessionId?: string;
    command?: string;
    cwd?: string;
    output?: string;
    exitCode?: number;
    language?: string;
    title?: string;
  }): Promise<ITerminalInstance> {
    if (req.ptySessionId) {
      const existing = this.instances.find(
        (inst) => !inst.isDisposed && inst.shellLaunchConfig.attachSessionId === req.ptySessionId,
      );
      if (existing) {
        this.setActiveInstance(existing);
        existing.focus(true);
        return existing;
      }
    }

    const rawTitle = (req.title || req.command || "Command").trim().replace(/\s+/g, " ");
    const tabName = rawTitle.length > 32 ? `${rawTitle.slice(0, 29)}...` : rawTitle;
    let replayTranscript: string | undefined;
    if (!req.ptySessionId) {
      const lines: string[] = [];
      const prompt = req.language === "powershell" ? "PS>" : "$";
      if (req.command) {
        lines.push(`\x1b[2m${prompt}\x1b[0m \x1b[1m${req.command}\x1b[0m`);
      }
      if (req.output?.trim()) {
        lines.push(req.output.replace(/\r?\n/g, "\r\n"));
      }
      if (typeof req.exitCode === "number") {
        lines.push(`\x1b[2m[exit code ${req.exitCode}]\x1b[0m`);
      }
      if (lines.length > 0) {
        replayTranscript = `${lines.join("\r\n")}\r\n\x1b[2m${"─".repeat(48)}\x1b[0m\r\n`;
      }
    }

    return this.createTerminal({
      cwd: req.cwd ?? this._defaultCwd,
      config: {
        name: tabName,
        customTitle: true,
        attachSessionId: req.ptySessionId,
        replayTranscript,
      },
    });
  }

  async getActiveOrCreateInstance(cwd?: string): Promise<ITerminalInstance> {
    if (cwd) {
      this._defaultCwd = cwd;
    }
    if (this.activeInstance && !this.activeInstance.isDisposed) {
      return this.activeInstance;
    }
    if (this.instances.length > 0) {
      const first = this.instances[0];
      this.setActiveInstance(first);
      return first;
    }
    return this.createTerminal({ cwd });
  }

  safeDisposeTerminalInstance(instance: ITerminalInstance): void {
    instance.dispose();
  }

  private _addGroup(group: ITerminalGroup): void {
    this._groups.push(group);
    const disposables = [
      group.onInstancesChanged(() => {
        this._onDidChangeInstances.fire();
      }),
      group.onDidChangeActiveInstance((inst) => {
        if (group === this.activeGroup) {
          this._onDidChangeActiveInstance.fire(inst);
        }
      }),
      group.onDisposed(() => {
        this._removeGroup(group);
      }),
    ];
    this._groupDisposables.set(group, {
      dispose: () => disposables.forEach((d) => d.dispose()),
    });

    if (this._terminalContainer) {
      group.attachToElement(this._terminalContainer);
    }

    const newIndex = this._groups.length - 1;
    this._activeGroupIndex = newIndex;
    this._groups.forEach((g, i) => g.setVisible(i === newIndex));
    this._onDidChangeGroups.fire();
    this._onDidChangeInstances.fire();
    this._onDidChangeActiveGroup.fire(group);
    this._onDidChangeActiveInstance.fire(group.activeInstance);
    group.activeInstance?.focus();
  }

  private _removeGroup(group: ITerminalGroup): void {
    const idx = this._groups.indexOf(group);
    if (idx < 0) return;

    this._groups.splice(idx, 1);
    this._groupDisposables.deleteAndDispose(group);

    if (this._groups.length === 0) {
      this._activeGroupIndex = -1;
      this._onDidChangeGroups.fire();
      this._onDidChangeInstances.fire();
      this._onDidChangeActiveGroup.fire(undefined);
      this._onDidChangeActiveInstance.fire(undefined);
      return;
    }

    const nextIdx = Math.min(idx, this._groups.length - 1);
    this._activeGroupIndex = nextIdx;
    this._groups.forEach((g, i) => g.setVisible(i === nextIdx));
    this._onDidChangeGroups.fire();
    this._onDidChangeInstances.fire();
    this._onDidChangeActiveGroup.fire(this._groups[nextIdx]);
    this._onDidChangeActiveInstance.fire(this._groups[nextIdx].activeInstance);
  }

  private _getGroupForInstance(instance: ITerminalInstance): ITerminalGroup | undefined {
    return this._groups.find((g) => g.terminalInstances.includes(instance));
  }

  override dispose(): void {
    for (const group of [...this._groups]) {
      group.dispose();
    }
    this._groups.length = 0;
    super.dispose();
  }
}

let sharedTerminalService: TerminalService | undefined;

export function getTerminalService(): TerminalService {
  if (!sharedTerminalService) {
    sharedTerminalService = new TerminalService();
  }
  return sharedTerminalService;
}
