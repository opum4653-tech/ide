/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminalGroup.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from "../../../../base/common/event.js";
import { Disposable, DisposableMap } from "../../../../base/common/lifecycle.js";
import "../../../../base/browser/ui/splitview/splitview.css";
import "../../../../base/browser/ui/sash/sash.css";
import type { IShellLaunchConfig } from "../../../../platform/terminal/common/terminal.js";
import { TerminalInstance } from "./terminalInstance.js";
import type { ITerminalGroup, ITerminalInstance } from "./terminal.js";

const MIN_PANE_RATIO = 0.12;

export class TerminalGroup extends Disposable implements ITerminalGroup {
  private readonly _groupElement: HTMLElement;
  private readonly _splitViewElement: HTMLElement;
  private readonly _scrollableElement: HTMLElement;
  private readonly _splitContainer: HTMLElement;
  private readonly _sashContainer: HTMLElement;

  private readonly _instances: ITerminalInstance[] = [];
  private readonly _instanceDisposables = this._register(new DisposableMap<ITerminalInstance>());
  private _ratios: number[] = [];
  private _activeInstanceIndex = -1;
  private _container?: HTMLElement;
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

    this._splitViewElement = document.createElement("div");
    this._splitViewElement.className = "monaco-split-view2 horizontal separator-border";

    this._sashContainer = document.createElement("div");
    this._sashContainer.className = "sash-container";

    this._scrollableElement = document.createElement("div");
    this._scrollableElement.className = "monaco-scrollable-element";

    this._splitContainer = document.createElement("div");
    this._splitContainer.className = "split-view-container";

    this._scrollableElement.appendChild(this._splitContainer);
    this._splitViewElement.appendChild(this._sashContainer);
    this._splitViewElement.appendChild(this._scrollableElement);
    this._groupElement.appendChild(this._splitViewElement);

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
    this._container = element;
    if (this._groupElement.parentElement !== element) {
      element.appendChild(this._groupElement);
    }
    for (const instance of this._instances) {
      const paneView = this._ensurePaneContainer(instance);
      instance.attachToElement(paneView);
    }
    this._renderSplitPanes();
  }

  split(shellLaunchConfig: IShellLaunchConfig): ITerminalInstance {
    const active = this.activeInstance;
    const inheritedCwd = shellLaunchConfig.cwd || active?.cwd;
    const child = new TerminalInstance({
      ...shellLaunchConfig,
      cwd: inheritedCwd,
    });
    const insertAt = this._activeInstanceIndex >= 0 ? this._activeInstanceIndex + 1 : this._instances.length;
    this.addInstance(child, insertAt);
    return child;
  }

  addInstance(instance: ITerminalInstance, index?: number): void {
    const insertIdx =
      index !== undefined && index >= 0 && index <= this._instances.length
        ? index
        : this._instances.length;
    this._instances.splice(insertIdx, 0, instance);
    this._rebalanceEqualRatios();

    const disposable = instance.onDisposed(() => {
      this.removeInstance(instance);
    });
    const focusDisposable = instance.onDidFocus(() => {
      const idx = this._instances.indexOf(instance);
      if (idx >= 0 && idx !== this._activeInstanceIndex) {
        this._activeInstanceIndex = idx;
        this._onDidChangeActiveInstance.fire(instance);
      }
    });
    const titleDisposable = instance.onTitleChanged(() => {
      this._onInstancesChanged.fire();
    });
    this._instanceDisposables.set(instance, {
      dispose: () => {
        disposable.dispose();
        focusDisposable.dispose();
        titleDisposable.dispose();
      },
    });

    this._activeInstanceIndex = insertIdx;
    this._renderSplitPanes();
    this._onInstancesChanged.fire();
    this._onDidChangeActiveInstance.fire(instance);
  }

  removeInstance(instance: ITerminalInstance): void {
    const idx = this._instances.indexOf(instance);
    if (idx < 0) return;

    this._instances.splice(idx, 1);
    this._instanceDisposables.deleteAndDispose(instance);

    if (this._instances.length === 0) {
      this._activeInstanceIndex = -1;
      this.dispose();
      return;
    }

    this._rebalanceEqualRatios();
    this._activeInstanceIndex = Math.min(idx, this._instances.length - 1);
    this._renderSplitPanes();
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
      this._renderSplitPanes();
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
    this._renderSplitPanes();
  }

  private _rebalanceEqualRatios(): void {
    const count = this._instances.length;
    this._ratios = count > 0 ? Array.from({ length: count }, () => 1 / count) : [];
  }

  private _ensurePaneContainer(instance: ITerminalInstance): HTMLElement {
    const existing = instance.domElement.parentElement;
    if (existing && existing.classList.contains("split-view-view")) {
      return existing;
    }
    const view = document.createElement("div");
    view.className = "split-view-view visible";
    instance.attachToElement(view);
    return view;
  }

  private _renderSplitPanes(): void {
    if (!this._container && this._groupElement.parentElement) {
      this._container = this._groupElement.parentElement;
    }
    const totalWidth = this._width || this._splitContainer.clientWidth || 600;
    const totalHeight = this._height || this._splitContainer.clientHeight || 220;

    const views: HTMLElement[] = this._instances.map((inst) => this._ensurePaneContainer(inst));
    this._splitContainer.replaceChildren(...views);

    let left = 0;
    const sashNodes: HTMLElement[] = [];

    for (let i = 0; i < this._instances.length; i++) {
      const ratio = this._ratios[i] ?? 1 / this._instances.length;
      const paneWidth =
        i === this._instances.length - 1
          ? Math.max(80, Math.round(totalWidth - left))
          : Math.max(80, Math.round(totalWidth * ratio));
      const view = views[i];
      view.className = "split-view-view visible";
      view.style.left = `${left}px`;
      view.style.width = `${paneWidth}px`;
      view.style.height = "100%";

      this._instances[i].attachToElement(view);
      this._instances[i].setVisible(this._visible);
      if (this._visible) {
        this._instances[i].layout({ width: paneWidth, height: totalHeight });
      }

      if (i > 0) {
        const sashLeft = left;
        const sashIndex = i - 1;
        const sash = document.createElement("div");
        sash.className = "monaco-sash vertical";
        sash.style.left = `${sashLeft - 2}px`;
        sash.addEventListener("pointerdown", (downEv) => {
          downEv.preventDefault();
          sash.classList.add("active");
          const startX = downEv.clientX;
          const startLeftRatio = this._ratios[sashIndex];
          const startRightRatio = this._ratios[sashIndex + 1];
          const combinedRatio = startLeftRatio + startRightRatio;

          const onMove = (moveEv: PointerEvent) => {
            const containerWidth = this._splitContainer.clientWidth || totalWidth || 600;
            const deltaRatio = (moveEv.clientX - startX) / containerWidth;
            const nextLeft = Math.min(
              combinedRatio - MIN_PANE_RATIO,
              Math.max(MIN_PANE_RATIO, startLeftRatio + deltaRatio),
            );
            this._ratios[sashIndex] = nextLeft;
            this._ratios[sashIndex + 1] = combinedRatio - nextLeft;
            this._renderSplitPanes();
          };
          const onUp = () => {
            sash.classList.remove("active");
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
        });
        sashNodes.push(sash);
      }

      left += paneWidth;
    }

    this._sashContainer.replaceChildren(...sashNodes);
  }

  override dispose(): void {
    for (const instance of [...this._instances]) {
      instance.dispose();
    }
    this._instances.length = 0;
    this._groupElement.remove();
    this._onDisposed.fire(this);
    super.dispose();
  }
}
