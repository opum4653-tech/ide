/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminalGroup.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae (modified: uses the official SplitView and
 *  NinIDE's terminal instance contract).
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import {
  Sizing,
  SplitView,
  type ISplitViewView,
} from "monaco-editor/esm/vs/base/browser/ui/splitview/splitview";
import { Emitter } from "../../../../base/common/event.js";
import { Disposable, DisposableMap } from "../../../../base/common/lifecycle.js";
import "../../../../base/browser/ui/splitview/splitview.css";
import type { IShellLaunchConfig } from "../../../../platform/workspace/terminal/common/terminal.js";
import { TerminalInstance } from "./terminalInstance.js";
import type { ITerminalGroup, ITerminalInstance } from "./terminal.js";

const SPLIT_PANE_MIN_SIZE = 80;

/** Official SplitView item that hosts one terminal instance, mirroring VS Code's SplitPane. */
class SplitPane implements ISplitViewView {
  readonly minimumSize = SPLIT_PANE_MIN_SIZE;
  readonly maximumSize = Number.MAX_VALUE;
  readonly onDidChange = () => ({ dispose: () => undefined });
  readonly element: HTMLElement;
  private _orthogonalSize: number;

  constructor(
    readonly instance: ITerminalInstance,
    orthogonalSize: number,
  ) {
    this._orthogonalSize = orthogonalSize;
    this.element = document.createElement("div");
    this.element.className = "terminal-split-pane";
    this.instance.attachToElement(this.element);
  }

  layout(size: number): void {
    if (!size || !this._orthogonalSize) return;
    this.instance.layout({ width: size, height: this._orthogonalSize });
  }

  orthogonalLayout(size: number): void {
    this._orthogonalSize = size;
  }
}

export class TerminalGroup extends Disposable implements ITerminalGroup {
  private readonly _groupElement: HTMLElement;
  private _splitView: SplitView;
  private readonly _panes = new Map<ITerminalInstance, SplitPane>();
  private readonly _instances: ITerminalInstance[] = [];
  private readonly _instanceDisposables = this._register(new DisposableMap<ITerminalInstance>());
  private _activeInstanceIndex = -1;
  private _width = 0;
  private _height = 0;
  private _visible = false;

  private readonly _onDisposed = this._register(new Emitter<ITerminalGroup>());
  readonly onDisposed = this._onDisposed.event;

  private readonly _onDidChangeActiveInstance = this._register(
    new Emitter<ITerminalInstance | undefined>(),
  );
  readonly onDidChangeActiveInstance = this._onDidChangeActiveInstance.event;

  private readonly _onInstancesChanged = this._register(new Emitter<void>());
  readonly onInstancesChanged = this._onInstancesChanged.event;

  constructor(initialConfig: IShellLaunchConfig | ITerminalInstance) {
    super();

    this._groupElement = document.createElement("div");
    this._groupElement.className = "terminal-group";
    this._splitView = this._createSplitView();

    const firstInstance =
      "instanceId" in initialConfig ? initialConfig : new TerminalInstance(initialConfig);
    this.addInstance(firstInstance);
  }

  get activeInstance(): ITerminalInstance | undefined {
    if (this._activeInstanceIndex < 0 || this._activeInstanceIndex >= this._instances.length) {
      return undefined;
    }
    return this._instances[this._activeInstanceIndex];
  }

  set activeInstance(value: ITerminalInstance | undefined) {
    if (!value) return;
    const idx = this._instances.indexOf(value);
    if (idx >= 0) {
      this.setActiveInstanceByIndex(idx);
    }
  }

  get terminalInstances(): readonly ITerminalInstance[] {
    return this._instances;
  }

  attachToElement(element: HTMLElement): void {
    if (this._groupElement.parentElement !== element) {
      element.appendChild(this._groupElement);
    }
    for (const instance of this._instances) {
      instance.setVisible(this._visible);
    }
    if (this._visible) {
      this.layout(this._width, this._height);
    }
  }

  split(shellLaunchConfig: IShellLaunchConfig): ITerminalInstance {
    const active = this.activeInstance;
    const inheritedCwd = shellLaunchConfig.cwd || active?.cwd;
    const child = new TerminalInstance({
      ...shellLaunchConfig,
      cwd: inheritedCwd,
    });
    const insertAt =
      this._activeInstanceIndex >= 0 ? this._activeInstanceIndex + 1 : this._instances.length;
    this.addInstance(child, insertAt);
    return child;
  }

  addInstance(instance: ITerminalInstance, index?: number): void {
    const insertIdx =
      index !== undefined && index >= 0 && index <= this._instances.length
        ? index
        : this._instances.length;
    this._instances.splice(insertIdx, 0, instance);

    const pane = new SplitPane(instance, this._height);
    this._panes.set(instance, pane);
    this._splitView.addView(pane, Sizing.Distribute, insertIdx);

    const disposable = instance.onDisposed(() => this.removeInstance(instance));
    const focusDisposable = instance.onDidFocus(() => {
      const idx = this._instances.indexOf(instance);
      if (idx >= 0 && idx !== this._activeInstanceIndex) {
        this._activeInstanceIndex = idx;
        this._onDidChangeActiveInstance.fire(instance);
      }
    });
    const titleDisposable = instance.onTitleChanged(() => this._onInstancesChanged.fire());
    this._instanceDisposables.set(instance, {
      dispose: () => {
        disposable.dispose();
        focusDisposable.dispose();
        titleDisposable.dispose();
      },
    });

    this._activeInstanceIndex = insertIdx;
    this._layoutSplitView();
    this._onInstancesChanged.fire();
    this._onDidChangeActiveInstance.fire(instance);
  }

  removeInstance(instance: ITerminalInstance): void {
    const idx = this._instances.indexOf(instance);
    if (idx < 0) return;

    this._instances.splice(idx, 1);
    this._panes.delete(instance);
    this._instanceDisposables.deleteAndDispose(instance);
    this._rebuildSplitView();

    if (this._instances.length === 0) {
      this._activeInstanceIndex = -1;
      this.dispose();
      return;
    }

    this._activeInstanceIndex = Math.min(idx, this._instances.length - 1);
    this._layoutSplitView();
    this._onInstancesChanged.fire();
    this._onDidChangeActiveInstance.fire(this.activeInstance);
  }

  setActiveInstanceByIndex(index: number): void {
    if (index < 0 || index >= this._instances.length) return;
    this._activeInstanceIndex = index;
    const active = this._instances[index];
    this._onDidChangeActiveInstance.fire(active);
    active.focus();
  }

  setVisible(visible: boolean): void {
    this._visible = visible;
    this._groupElement.style.display = visible ? "" : "none";
    for (const instance of this._instances) {
      instance.setVisible(visible);
    }
    if (visible) {
      this._layoutSplitView();
    }
  }

  focusPreviousPane(): void {
    if (this._instances.length <= 1) return;
    const prev = (this._activeInstanceIndex - 1 + this._instances.length) % this._instances.length;
    this.setActiveInstanceByIndex(prev);
  }

  focusNextPane(): void {
    if (this._instances.length <= 1) return;
    const next = (this._activeInstanceIndex + 1) % this._instances.length;
    this.setActiveInstanceByIndex(next);
  }

  layout(width: number, height: number): void {
    this._width = width;
    this._height = height;
    if (!this._visible) return;
    for (const pane of this._panes.values()) {
      pane.orthogonalLayout(height);
    }
    this._layoutSplitView();
  }

  private _createSplitView(): SplitView {
    const splitView = new SplitView(this._groupElement, {
      orientation: 1,
      proportionalLayout: true,
    });
    splitView.onDidSashReset(() => splitView.distributeViewSizes());
    return splitView;
  }

  private _rebuildSplitView(): void {
    const previous = this._splitView;
    this._splitView = this._createSplitView();
    for (const instance of this._instances) {
      const pane = this._panes.get(instance);
      if (pane) this._splitView.addView(pane, Sizing.Distribute);
    }
    previous.dispose();
    this._layoutSplitView();
  }

  private _layoutSplitView(): void {
    const totalWidth = this._width || this._groupElement.clientWidth || 600;
    const totalHeight = this._height || this._groupElement.clientHeight || 220;
    this._splitView.layout(totalWidth);
    for (let i = 0; i < this._instances.length; i += 1) {
      const pane = this._panes.get(this._instances[i]);
      if (!pane) continue;
      pane.orthogonalLayout(totalHeight);
      pane.layout(this._splitView.getViewSize(i));
    }
  }

  override dispose(): void {
    for (const instance of [...this._instances]) {
      instance.dispose();
    }
    this._instances.length = 0;
    this._panes.clear();
    this._splitView.dispose();
    this._groupElement.remove();
    this._onDisposed.fire(this);
    super.dispose();
  }
}

