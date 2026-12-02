/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminalTabsList.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from "../../../../base/common/lifecycle.js";
import { TitleEventSource } from "../../../../platform/terminal/common/terminal.js";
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

export class TerminalTabList extends Disposable {
  private readonly _rowsContainer: HTMLElement;
  private _renamingInstanceId: number | undefined;
  private _hasText = true;

  constructor(
    private readonly _container: HTMLElement,
    private readonly _terminalService: ITerminalService,
  ) {
    super();
    this._container.setAttribute("role", "listbox");
    this._container.setAttribute("aria-label", "Terminal Tabs");

    this._rowsContainer = document.createElement("div");
    this._rowsContainer.className = "monaco-list";
    this._container.appendChild(this._rowsContainer);

    this._register(this._terminalService.onDidChangeInstances(() => this.refresh()));
    this._register(this._terminalService.onDidChangeActiveInstance(() => this.refresh()));
    this._register(this._terminalService.onDidChangeGroups(() => this.refresh()));

    this.refresh();
  }

  get hasText(): boolean {
    return this._hasText;
  }

  setHasText(hasText: boolean): void {
    this._hasText = hasText;
    this.refresh();
  }

  layout(): void {
    const width = this._container.clientWidth;
    if (width > 0) {
      this._hasText = width >= TerminalTabsListSizes.MidpointViewWidth;
    }
  }

  refresh(): void {
    const active = this._terminalService.activeInstance;
    const rows: HTMLElement[] = [];

    for (const group of this._terminalService.groups) {
      const groupInstances = group.terminalInstances;
      groupInstances.forEach((instance, idxInGroup) => {
        const isFirst = idxInGroup === 0;
        const isLast = idxInGroup === groupInstances.length - 1;
        const isSplit = groupInstances.length > 1;
        rows.push(
          this._renderRow(instance, instance === active, isSplit, isFirst, isLast),
        );
      });
    }

    this._rowsContainer.replaceChildren(...rows);
  }

  private _renderRow(
    instance: ITerminalInstance,
    isActive: boolean,
    isSplit: boolean,
    isFirst: boolean,
    isLast: boolean,
  ): HTMLElement {
    const row = document.createElement("div");
    row.className =
      "monaco-list-row" + (isActive ? " selected focused" : "");
    row.style.height = `${TerminalTabsListSizes.TabHeight}px`;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(isActive));

    const entry = document.createElement("div");
    entry.className =
      "terminal-tabs-entry" + (isActive ? " is-active" : "");

    const label = document.createElement("div");
    label.className = "monaco-icon-label";
    label.style.display = "flex";
    label.style.alignItems = "center";
    label.style.justifyContent = "space-between";
    label.style.height = "100%";
    label.style.gap = "4px";

    const leftPart = document.createElement("div");
    leftPart.className = "monaco-icon-label-container";
    leftPart.style.display = "flex";
    leftPart.style.alignItems = "center";
    leftPart.style.minWidth = "0";
    leftPart.style.flex = "1";
    leftPart.style.gap = "5px";

    if (isSplit) {
      const splitGlyph = document.createElement("span");
      splitGlyph.className = "terminal-split-annotation";
      splitGlyph.textContent = isFirst ? "┌" : isLast ? "└" : "├";
      leftPart.appendChild(splitGlyph);
    }

    const icon = document.createElement("span");
    icon.className = `codicon codicon-${instance.icon || "terminal"}`;
    icon.style.flexShrink = "0";
    leftPart.appendChild(icon);

    if (this._renamingInstanceId === instance.instanceId) {
      const input = document.createElement("input");
      input.type = "text";
      input.value = instance.title;
      input.className = "terminal-rename-input";
      const commitRename = () => {
        const next = input.value.trim();
        this._renamingInstanceId = undefined;
        if (next) {
          instance.rename(next, TitleEventSource.Api);
        }
        this.refresh();
      };
      input.addEventListener("blur", commitRename);
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") commitRename();
        if (ev.key === "Escape") {
          this._renamingInstanceId = undefined;
          this.refresh();
        }
      });
      leftPart.appendChild(input);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else if (this._hasText) {
      const nameSpan = document.createElement("span");
      nameSpan.className = "monaco-icon-name-container";
      nameSpan.textContent = instance.title || "Terminal";
      nameSpan.style.overflow = "hidden";
      nameSpan.style.textOverflow = "ellipsis";
      nameSpan.style.whiteSpace = "nowrap";
      leftPart.appendChild(nameSpan);
    }

    const actions = document.createElement("div");
    actions.className = "actions monaco-action-bar";

    const splitBtn = document.createElement("button");
    splitBtn.type = "button";
    splitBtn.className = "action-label codicon codicon-split-horizontal";
    splitBtn.title = "Split Terminal";
    splitBtn.setAttribute("aria-label", "Split Terminal");
    splitBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      void this._terminalService.splitInstance(instance);
    });

    const killBtn = document.createElement("button");
    killBtn.type = "button";
    killBtn.className = "action-label codicon codicon-trash";
    killBtn.title = "Kill Terminal";
    killBtn.setAttribute("aria-label", "Kill Terminal");
    killBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      this._terminalService.safeDisposeTerminalInstance(instance);
    });

    actions.append(splitBtn, killBtn);
    label.append(leftPart, actions);
    entry.appendChild(label);
    row.appendChild(entry);

    row.addEventListener("click", () => {
      this._terminalService.setActiveInstance(instance);
      instance.focus(true);
    });
    row.addEventListener("dblclick", (ev) => {
      ev.stopPropagation();
      this._renamingInstanceId = instance.instanceId;
      this.refresh();
    });

    return row;
  }
}
