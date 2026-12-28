/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminalTabsList.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae (modified: uses the official ListWidget and
 *  ActionBar with NinIDE's terminal service contract).
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { Action } from "monaco-editor/esm/vs/base/common/actions";
import { ActionBar } from "monaco-editor/esm/vs/base/browser/ui/actionbar/actionbar";
import {
  List,
  type IListRenderer,
  type IListVirtualDelegate,
} from "monaco-editor/esm/vs/base/browser/ui/list/listWidget";
import { Disposable } from "../../../../base/common/lifecycle.js";
import { TitleEventSource } from "../../../../platform/workspace/terminal/common/terminal.js";
import type { ITerminalInstance, ITerminalService } from "./terminal.js";

export const enum TerminalTabsListSizes {
  TabHeight = 22,
  NarrowViewWidth = 46,
  WideViewMinimumWidth = 80,
  DefaultWidth = 128,
  MidpointViewWidth = (TerminalTabsListSizes.NarrowViewWidth + TerminalTabsListSizes.WideViewMinimumWidth) / 2,
  ActionbarMinimumWidth = 105,
  MaximumWidth = 500,
}

interface TabTemplate {
  entry: HTMLElement;
  leftPart: HTMLElement;
  splitGlyph: HTMLElement;
  icon: HTMLElement;
  name: HTMLElement;
  actions: HTMLElement;
  actionBar: ActionBar;
  renameInput?: HTMLInputElement;
}

export class TerminalTabList extends Disposable {
  private readonly _list: List<ITerminalInstance>;
  private _renamingInstanceId: number | undefined;
  private _hasText = true;

  constructor(
    private readonly _container: HTMLElement,
    private readonly _terminalService: ITerminalService,
  ) {
    super();
    this._container.setAttribute("role", "listbox");
    this._container.setAttribute("aria-label", "Terminal Tabs");

    const delegate: IListVirtualDelegate<ITerminalInstance> = {
      getHeight: () => TerminalTabsListSizes.TabHeight,
      getTemplateId: () => "terminal.tabs",
    };
    const renderer = this._createRenderer();
    this._list = this._register(
      new List("TerminalTabsList", this._container, delegate, [renderer], {
        identityProvider: { getId: (instance: ITerminalInstance) => String(instance.instanceId) },
        multipleSelectionSupport: false,
        keyboardSupport: true,
        mouseSupport: true,
        accessibilityProvider: {
          getAriaLabel: (instance: ITerminalInstance) => instance.title || "Terminal",
          getWidgetAriaLabel: () => "Terminal Tabs",
        },
      }),
    );

    this._register(this._terminalService.onDidChangeInstances(() => this.refresh()));
    this._register(this._terminalService.onDidChangeActiveInstance(() => this.refresh()));
    this._register(this._terminalService.onDidChangeGroups(() => this.refresh()));
    this._register(
      this._list.onDidChangeSelection((event) => {
        const instance = event.elements[0];
        if (!instance || instance === this._terminalService.activeInstance) return;
        this._terminalService.setActiveInstance(instance);
        instance.focus(true);
      }),
    );

    this.refresh();
  }

  get hasText(): boolean {
    return this._hasText;
  }

  setHasText(hasText: boolean): void {
    if (this._hasText === hasText) return;
    this._hasText = hasText;
    this.refresh();
  }

  layout(): void {
    const width = this._container.clientWidth;
    const height = this._container.clientHeight;
    if (width > 0) {
      this._hasText = width >= TerminalTabsListSizes.MidpointViewWidth;
    }
    this._list.layout(height > 0 ? height : undefined, width > 0 ? width : undefined);
  }

  refresh(): void {
    const instances: ITerminalInstance[] = [];
    for (const group of this._terminalService.groups) {
      instances.push(...group.terminalInstances);
    }
    this._list.splice(0, this._list.length, instances);
    const active = this._terminalService.activeInstance;
    const activeIndex = active ? instances.indexOf(active) : -1;
    if (activeIndex >= 0) {
      this._list.setFocus([activeIndex]);
      this._list.setSelection([activeIndex]);
    }
    this.layout();
  }

  private _splitGlyphFor(instance: ITerminalInstance): string {
    const group = this._terminalService.groups.find((g) => g.terminalInstances.includes(instance));
    if (!group || group.terminalInstances.length <= 1) return "";
    const idx = group.terminalInstances.indexOf(instance);
    if (idx === 0) return "┌";
    if (idx === group.terminalInstances.length - 1) return "└";
    return "├";
  }

  private _createRenderer(): IListRenderer<ITerminalInstance, TabTemplate> {
    return {
      templateId: "terminal.tabs",
      renderTemplate: (container): TabTemplate => {
        container.classList.add("terminal-tabs-entry");
        const label = document.createElement("div");
        label.className = "monaco-icon-label";
        const leftPart = document.createElement("div");
        leftPart.className = "monaco-icon-label-container";
        const splitGlyph = document.createElement("span");
        splitGlyph.className = "terminal-split-annotation";
        const icon = document.createElement("span");
        icon.className = "codicon";
        const name = document.createElement("span");
        name.className = "monaco-icon-name-container";
        leftPart.append(splitGlyph, icon, name);
        const actions = document.createElement("div");
        actions.className = "actions";
        const actionBar = new ActionBar(actions);
        label.append(leftPart, actions);
        container.appendChild(label);
        return { entry: container, leftPart, splitGlyph, icon, name, actions, actionBar };
      },
      renderElement: (instance, _index, template): void => {
        const isActive = instance === this._terminalService.activeInstance;
        template.entry.classList.toggle("is-active", isActive);
        template.entry.setAttribute("aria-selected", String(isActive));
        const glyph = this._splitGlyphFor(instance);
        template.splitGlyph.textContent = glyph;
        template.splitGlyph.style.display = glyph ? "" : "none";
        template.icon.className = `codicon codicon-${instance.icon || "terminal"}`;
        template.name.textContent = this._hasText ? instance.title || "Terminal" : "";
        template.name.style.display = this._hasText ? "" : "none";

        if (template.renameInput) {
          template.renameInput.remove();
          template.renameInput = undefined;
        }
        if (this._renamingInstanceId === instance.instanceId) {
          const input = document.createElement("input");
          input.type = "text";
          input.value = instance.title;
          input.className = "terminal-rename-input";
          const commit = () => {
            const next = input.value.trim();
            this._renamingInstanceId = undefined;
            if (next) instance.rename(next, TitleEventSource.Api);
            this.refresh();
          };
          input.addEventListener("blur", commit);
          input.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") commit();
            if (ev.key === "Escape") {
              this._renamingInstanceId = undefined;
              this.refresh();
            }
          });
          template.leftPart.appendChild(input);
          template.renameInput = input;
          requestAnimationFrame(() => {
            input.focus();
            input.select();
          });
        }

        template.actionBar.clear();
        template.actionBar.push(
          new Action("terminal.tabs.split", "Split Terminal", "codicon codicon-split-horizontal", true, () => {
            void this._terminalService.splitInstance(instance);
          }),
          { icon: true, label: false },
        );
        template.actionBar.push(
          new Action("terminal.tabs.kill", "Kill Terminal", "codicon codicon-trash", true, () => {
            this._terminalService.safeDisposeTerminalInstance(instance);
          }),
          { icon: true, label: false },
        );

        template.entry.ondblclick = (ev) => {
          ev.stopPropagation();
          this._renamingInstanceId = instance.instanceId;
          this.refresh();
        };
      },
      disposeElement: (_instance, _index, template): void => {
        template.renameInput?.remove();
        template.renameInput = undefined;
        template.actionBar.clear();
      },
      disposeTemplate: (template): void => {
        template.actionBar.clear();
        template.actionBar.dispose();
      },
    };
  }

}
