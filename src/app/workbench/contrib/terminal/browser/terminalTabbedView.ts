/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminalTabbedView.ts &
 *  terminalView.ts at 3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, toDisposable } from "../../../../base/common/lifecycle.js";
import { product } from "@app/product";
import type { ITerminalProfile } from "../../../../platform/workspace/terminal/common/terminal.js";
import type { ITerminalService } from "./terminal.js";
import { TerminalTabList, TerminalTabsListSizes } from "./terminalTabsList.js";

const STORAGE_TABS_WIDTH_KEY = "app.terminal.tabsListWidth";
const STORAGE_PANEL_HEIGHT_KEY = "app.terminal.panelHeight";
const DEFAULT_PANEL_HEIGHT = 250;
const MIN_PANEL_HEIGHT = 140;
const MAX_PANEL_HEIGHT = 560;

export interface ITerminalTabbedViewOptions {
  onClose?: () => void;
  defaultCwd?: string;
}

export class TerminalTabbedView extends Disposable {
  private readonly _panelElement: HTMLElement;
  private readonly _topSash: HTMLElement;
  private readonly _titleBar: HTMLElement;
  private readonly _singleTabPill: HTMLElement;
  private readonly _profileMenuEl: HTMLElement;
  private readonly _findWidgetEl: HTMLElement;
  private readonly _findInputEl: HTMLInputElement;
  private readonly _paneBody: HTMLElement;
  private readonly _splitContainer: HTMLElement;
  private readonly _terminalOuterContainer: HTMLElement;
  private readonly _terminalGroupsContainer: HTMLElement;
  private readonly _watermarkEl: HTMLElement;
  private readonly _tabsContainer: HTMLElement;
  private readonly _tabsSash: HTMLElement;
  private readonly _tabList: TerminalTabList;

  private _panelHeight = DEFAULT_PANEL_HEIGHT;
  private _maximized = false;
  private _tabsWidth = TerminalTabsListSizes.DefaultWidth;
  private _findOpen = false;
  private _profileMenuOpen = false;
  private _hadInstances = false;
  private _resizeObserver?: ResizeObserver;

  constructor(
    private readonly _parentElement: HTMLElement,
    private readonly _terminalService: ITerminalService,
    private readonly _options: ITerminalTabbedViewOptions = {},
  ) {
    super();

    try {
      const savedHeight = Number(localStorage.getItem(STORAGE_PANEL_HEIGHT_KEY));
      if (Number.isFinite(savedHeight) && savedHeight >= MIN_PANEL_HEIGHT && savedHeight <= MAX_PANEL_HEIGHT) {
        this._panelHeight = savedHeight;
      }
      const savedTabsWidth = Number(localStorage.getItem(STORAGE_TABS_WIDTH_KEY));
      if (
        Number.isFinite(savedTabsWidth) &&
        savedTabsWidth >= TerminalTabsListSizes.NarrowViewWidth &&
        savedTabsWidth <= TerminalTabsListSizes.MaximumWidth
      ) {
        this._tabsWidth = savedTabsWidth;
      }
    } catch {
      // Ignore storage access errors
    }

    this._panelElement = document.createElement("div");
    this._panelElement.className = "part panel bottom vscode-terminal-panel";
    this._panelElement.setAttribute("data-testid", "vscode-terminal-panel");

    // Top horizontal sash (matches VS Code bottom panel sash)
    this._topSash = document.createElement("div");
    this._topSash.className = "monaco-sash horizontal terminal-panel-sash";
    this._panelElement.appendChild(this._topSash);

    // VS Code composite panel title header + terminal action bar
    this._titleBar = document.createElement("div");
    this._titleBar.className = "composite title terminal-composite-title";

    const titleLeft = document.createElement("div");
    titleLeft.className = "composite-bar";
    const activePanelLabel = document.createElement("span");
    activePanelLabel.className = "terminal-panel-heading active";
    activePanelLabel.textContent = "TERMINAL";
    titleLeft.appendChild(activePanelLabel);

    this._singleTabPill = document.createElement("div");
    this._singleTabPill.className = "single-terminal-tab";
    titleLeft.appendChild(this._singleTabPill);

    const titleActions = document.createElement("div");
    titleActions.className = "title-actions monaco-action-bar";

    const newSplitGroup = document.createElement("div");
    newSplitGroup.className = "terminal-new-action-group";

    const newBtn = this._makeActionButton("codicon-add", "New Terminal", () => {
      void this._terminalService.createTerminal({ cwd: this._options.defaultCwd });
    });

    const profileDropBtn = this._makeActionButton("codicon-chevron-down", "Launch Profile...", (ev) => {
      ev.stopPropagation();
      this._toggleProfileMenu();
    });

    this._profileMenuEl = document.createElement("div");
    this._profileMenuEl.className = "app-dropdown terminal-profile-dropdown";
    this._profileMenuEl.setAttribute("role", "menu");
    this._profileMenuEl.style.display = "none";
    newSplitGroup.append(newBtn, profileDropBtn);
    this._panelElement.appendChild(this._profileMenuEl);

    const splitBtn = this._makeActionButton("codicon-split-horizontal", "Split Terminal", () => {
      const active = this._terminalService.activeInstance;
      if (active) {
        void this._terminalService.splitInstance(active);
      } else {
        void this._terminalService.createTerminal({ cwd: this._options.defaultCwd });
      }
    });

    const findBtn = this._makeActionButton("codicon-search", "Find in Terminal", () => {
      this._toggleFindWidget();
    });

    const clearBtn = this._makeActionButton("codicon-clear-all", "Clear Terminal", () => {
      this._terminalService.activeInstance?.clearBuffer();
      this._terminalService.activeInstance?.focus(true);
    });

    const killBtn = this._makeActionButton("codicon-trash", "Kill Terminal", () => {
      const active = this._terminalService.activeInstance;
      if (active) {
        this._terminalService.safeDisposeTerminalInstance(active);
      }
    });

    const maxBtn = this._makeActionButton("codicon-chevron-up", "Maximize Panel Size", () => {
      this._maximized = !this._maximized;
      maxBtn.classList.toggle("codicon-chevron-up", !this._maximized);
      maxBtn.classList.toggle("codicon-chevron-down", this._maximized);
      maxBtn.title = this._maximized ? "Restore Panel Size" : "Maximize Panel Size";
      this._applyPanelHeight();
    });

    const closeBtn = this._makeActionButton("codicon-close", "Close Panel", () => {
      this._options.onClose?.();
    });

    titleActions.append(newSplitGroup, splitBtn, findBtn, clearBtn, killBtn, maxBtn, closeBtn);
    this._titleBar.append(titleLeft, titleActions);
    this._panelElement.appendChild(this._titleBar);

    // Inline Find Widget bar (matches VS Code simple-find-part)
    this._findWidgetEl = document.createElement("div");
    this._findWidgetEl.className = "simple-find-part terminal-find-widget";
    this._findWidgetEl.style.display = "none";

    this._findInputEl = document.createElement("input");
    this._findInputEl.type = "text";
    this._findInputEl.className = "input";
    this._findInputEl.placeholder = "Find in terminal";
    this._findInputEl.addEventListener("input", () => {
      this._terminalService.activeInstance?.xterm?.findNext(this._findInputEl.value);
    });
    this._findInputEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        if (ev.shiftKey) {
          this._terminalService.activeInstance?.xterm?.findPrevious(this._findInputEl.value);
        } else {
          this._terminalService.activeInstance?.xterm?.findNext(this._findInputEl.value);
        }
      } else if (ev.key === "Escape") {
        this._toggleFindWidget(false);
      }
    });

    const findPrevBtn = this._makeActionButton("codicon-arrow-up", "Previous Match", () => {
      this._terminalService.activeInstance?.xterm?.findPrevious(this._findInputEl.value);
    });
    const findNextBtn = this._makeActionButton("codicon-arrow-down", "Next Match", () => {
      this._terminalService.activeInstance?.xterm?.findNext(this._findInputEl.value);
    });
    const findCloseBtn = this._makeActionButton("codicon-close", "Close", () => {
      this._toggleFindWidget(false);
    });

    this._findWidgetEl.append(this._findInputEl, findPrevBtn, findNextBtn, findCloseBtn);
    this._panelElement.appendChild(this._findWidgetEl);

    // VS Code pane-body.integrated-terminal + SplitView for terminal groups + right tabs-container
    this._paneBody = document.createElement("div");
    this._paneBody.className = "pane-body integrated-terminal";

    this._splitContainer = document.createElement("div");
    this._splitContainer.className = "terminal-split-root";

    this._terminalOuterContainer = document.createElement("div");
    this._terminalOuterContainer.className = "terminal-outer-container";

    this._terminalGroupsContainer = document.createElement("div");
    this._terminalGroupsContainer.className = "terminal-groups-container";
    this._terminalOuterContainer.appendChild(this._terminalGroupsContainer);

    this._watermarkEl = this._createTerminalWatermark();
    this._terminalOuterContainer.appendChild(this._watermarkEl);

    this._tabsSash = document.createElement("div");
    this._tabsSash.className = "monaco-sash vertical terminal-tabs-sash";

    this._tabsContainer = document.createElement("div");
    this._tabsContainer.className = "tabs-container has-text";
    const tabListContainer = document.createElement("div");
    tabListContainer.className = "tabs-list-container";
    const tabListEl = document.createElement("div");
    tabListEl.className = "tabs-list";
    tabListContainer.appendChild(tabListEl);
    this._tabsContainer.appendChild(tabListContainer);

    this._splitContainer.append(this._terminalOuterContainer, this._tabsSash, this._tabsContainer);
    this._paneBody.appendChild(this._splitContainer);
    this._panelElement.appendChild(this._paneBody);

    this._tabList = this._register(new TerminalTabList(tabListEl, this._terminalService));

    this._parentElement.appendChild(this._panelElement);
    this._terminalService.setContainers(this._paneBody, this._terminalGroupsContainer);

    this._bindSashInteractions();
    this._bindDocumentDismiss();

    this._register(this._terminalService.onDidChangeInstances(() => this._syncViewState()));
    this._register(this._terminalService.onDidChangeActiveInstance(() => this._syncViewState()));
    this._register(this._terminalService.onDidChangeGroups(() => this._syncViewState()));
    this._register(
      this._terminalService.onDidChangeAvailableProfiles((profiles) =>
        this._renderProfileMenu(profiles),
      ),
    );

    if (typeof ResizeObserver !== "undefined") {
      this._resizeObserver = new ResizeObserver(() => this.layout());
      this._resizeObserver.observe(this._panelElement);
      this._register(toDisposable(() => this._resizeObserver?.disconnect()));
    }

    this._applyPanelHeight();
    this._renderProfileMenu(this._terminalService.availableProfiles);
    void this._terminalService.refreshAvailableProfiles();
    this._syncViewState();
  }

  private _createTerminalWatermark(): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "vscode-terminal-watermark";
    wrap.setAttribute("data-testid", "wb-watermark");
    wrap.setAttribute("data-watermark-surface", "terminal");
    wrap.setAttribute("aria-hidden", "true");

    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "vscode-terminal-watermark__glyph");
    svg.setAttribute("viewBox", "0 0 256 256");
    svg.setAttribute("fill", "none");
    for (const d of [
      "M 38 44 L 72 44 L 72 196 L 38 196 Z",
      "M 68 44 L 104 44 L 170 162 L 170 44 L 200 44 L 200 196 L 164 196 L 98 78 L 98 196 L 68 196 Z",
    ]) {
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", "currentColor");
      svg.appendChild(path);
    }
    const chevron = document.createElementNS(ns, "path");
    chevron.setAttribute("d", "M 182 88 L 210 120 L 182 152");
    chevron.setAttribute("stroke", "currentColor");
    chevron.setAttribute("stroke-width", "16");
    chevron.setAttribute("stroke-linecap", "round");
    chevron.setAttribute("stroke-linejoin", "round");
    svg.appendChild(chevron);

    const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", "134");
    dot.setAttribute("cy", "216");
    dot.setAttribute("r", "10");
    dot.setAttribute("fill", "currentColor");
    svg.appendChild(dot);

    const label = document.createElement("span");
    label.className = "vscode-terminal-watermark__brand";
    label.textContent = product.nameShort;

    wrap.append(svg, label);
    return wrap;
  }

  private _makeActionButton(
    codiconClass: string,
    title: string,
    onClick: (ev: MouseEvent) => void,
  ): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `action-label codicon ${codiconClass}`;
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.addEventListener("click", onClick);
    return btn;
  }

  private _applyPanelHeight(): void {
    const height = this._maximized ? MAX_PANEL_HEIGHT : this._panelHeight;
    this._parentElement.style.flex = `0 0 ${height}px`;
    this._parentElement.style.height = `${height}px`;
    requestAnimationFrame(() => this.layout());
  }

  private _toggleFindWidget(forceState?: boolean): void {
    this._findOpen = forceState ?? !this._findOpen;
    this._findWidgetEl.style.display = this._findOpen ? "flex" : "none";
    if (this._findOpen) {
      requestAnimationFrame(() => {
        this._findInputEl.focus();
        this._findInputEl.select();
      });
    } else {
      this._terminalService.activeInstance?.xterm?.clearSearchDecorations();
      this._terminalService.activeInstance?.focus(true);
    }
    this.layout();
  }

  private _toggleProfileMenu(forceState?: boolean): void {
    this._profileMenuOpen = forceState ?? !this._profileMenuOpen;
    this._profileMenuEl.style.display = this._profileMenuOpen ? "flex" : "none";
    if (this._profileMenuOpen) {
      const btn = this._titleBar.querySelector(".terminal-new-action-group");
      if (btn) {
        const panelRect = this._panelElement.getBoundingClientRect();
        const btnRect = btn.getBoundingClientRect();
        const rightOffset = Math.max(8, Math.round(panelRect.right - btnRect.right));
        this._profileMenuEl.style.top = `${Math.round(btnRect.bottom - panelRect.top + 4)}px`;
        this._profileMenuEl.style.right = `${rightOffset}px`;
      }
    }
  }

  private _renderProfileMenu(profiles: readonly ITerminalProfile[]): void {
    const items: HTMLElement[] = [];
    for (const profile of profiles) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "monaco-menu-item";
      const icon = document.createElement("span");
      icon.className = `codicon codicon-${profile.icon || "terminal"}`;
      const label = document.createElement("span");
      label.textContent = profile.profileName;
      item.append(icon, label);
      if (profile.isDefault) {
        const badge = document.createElement("span");
        badge.className = "terminal-profile-default";
        badge.textContent = "Default";
        item.appendChild(badge);
      }
      item.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this._toggleProfileMenu(false);
        void this._terminalService.createTerminal({
          cwd: this._options.defaultCwd,
          config: {
            name: profile.profileName,
            executable: profile.path,
            args: profile.args,
            icon: profile.icon,
          },
        });
      });
      items.push(item);
    }
    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "monaco-menu-empty";
      empty.textContent = "Default Shell";
      items.push(empty);
    }
    this._profileMenuEl.replaceChildren(...items);
  }

  private _bindDocumentDismiss(): void {
    const onDocClick = (ev: MouseEvent) => {
      if (this._profileMenuOpen && !this._profileMenuEl.contains(ev.target as Node)) {
        this._toggleProfileMenu(false);
      }
    };
    document.addEventListener("click", onDocClick);
    this._register(toDisposable(() => document.removeEventListener("click", onDocClick)));
  }

  private _bindSashInteractions(): void {
    this._topSash.addEventListener("pointerdown", (downEv) => {
      downEv.preventDefault();
      try {
        this._topSash.setPointerCapture(downEv.pointerId);
      } catch {
        // Ignore capture error in synthetic events
      }
      this._topSash.classList.add("active");
      this._maximized = false;
      const startY = downEv.clientY;
      const startHeight = this._panelHeight;

      const onMove = (moveEv: PointerEvent) => {
        const delta = startY - moveEv.clientY;
        this._panelHeight = Math.max(
          MIN_PANEL_HEIGHT,
          Math.min(MAX_PANEL_HEIGHT, Math.round(startHeight + delta)),
        );
        this._applyPanelHeight();
      };
      const onUp = () => {
        this._topSash.classList.remove("active");
        try {
          this._topSash.releasePointerCapture(downEv.pointerId);
        } catch {
          // Ignore release error
        }
        try {
          localStorage.setItem(STORAGE_PANEL_HEIGHT_KEY, String(this._panelHeight));
        } catch {
          // Ignore storage error
        }
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });

    this._tabsSash.addEventListener("pointerdown", (downEv) => {
      downEv.preventDefault();
      this._tabsSash.classList.add("active");
      const startX = downEv.clientX;
      const startWidth = this._tabsWidth;

      const onMove = (moveEv: PointerEvent) => {
        const delta = startX - moveEv.clientX;
        this._tabsWidth = Math.max(
          TerminalTabsListSizes.NarrowViewWidth,
          Math.min(TerminalTabsListSizes.MaximumWidth, Math.round(startWidth + delta)),
        );
        this.layout();
      };
      const onUp = () => {
        this._tabsSash.classList.remove("active");
        try {
          localStorage.setItem(STORAGE_TABS_WIDTH_KEY, String(this._tabsWidth));
        } catch {
          // Ignore storage error
        }
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  private _syncViewState(): void {
    const instances = this._terminalService.instances;
    const active = this._terminalService.activeInstance;

    if (instances.length > 0) {
      this._hadInstances = true;
    } else if (this._hadInstances) {
      this._hadInstances = false;
      this._watermarkEl.style.display = "flex";
      this._options.onClose?.();
      return;
    }
    this._watermarkEl.style.display = instances.length === 0 ? "flex" : "none";

    // Match VS Code's tabs.hideCondition = 'singleTerminal': show tabs list when >= 2 terminals exist
    const showTabsList = instances.length > 1;
    this._tabsContainer.style.display = showTabsList ? "flex" : "none";
    this._tabsSash.style.display = showTabsList ? "block" : "none";

    if (active && instances.length === 1) {
      this._singleTabPill.style.display = "inline-flex";
      this._singleTabPill.replaceChildren();
      const icon = document.createElement("span");
      icon.className = `codicon codicon-${active.icon || "terminal"}`;
      const text = document.createElement("span");
      text.textContent = active.title || "Terminal";
      this._singleTabPill.append(icon, text);
    } else {
      this._singleTabPill.style.display = "none";
      this._singleTabPill.replaceChildren();
    }

    this._tabList.refresh();
    this.layout();
  }

  layout(): void {
    const showTabsList = this._terminalService.instances.length > 1;
    const totalWidth = this._paneBody.clientWidth;
    const totalHeight = this._paneBody.clientHeight;
    if (totalWidth <= 0 || totalHeight <= 0) return;

    const tabsWidth = showTabsList
      ? Math.min(this._tabsWidth, Math.max(TerminalTabsListSizes.NarrowViewWidth, Math.floor(totalWidth * 0.45)))
      : 0;
    this._tabsContainer.style.width = `${tabsWidth}px`;
    const hasText = tabsWidth >= TerminalTabsListSizes.MidpointViewWidth;
    this._tabsContainer.classList.toggle("has-text", hasText);
    this._tabList.setHasText(hasText);
    this._tabList.layout();

    const termWidth = Math.max(120, totalWidth - tabsWidth);
    this._terminalOuterContainer.style.width = `${termWidth}px`;
    this._terminalService.activeGroup?.layout(termWidth, totalHeight);
  }

  override dispose(): void {
    this._panelElement.remove();
    super.dispose();
  }
}
