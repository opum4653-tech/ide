/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  Columns2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Rows2,
  X,
} from "lucide-react";
import { useState } from "react";

import { DropdownMenu, DropdownMenuDivider } from "@app/ui-primitives";

import type { SplitDirection } from "./splitPaneController";

export interface SplitPaneHeaderProps {
  paneId: string;
  isActive: boolean;
  isRunning: boolean;
  canSplit: boolean;
  canClose: boolean;
  isMaximized: boolean;
  onSplit: (direction: SplitDirection) => void;
  onClose: () => void;
  onToggleMaximize: () => void;
}

export function SplitPaneHeader({
  paneId,
  isActive,
  isRunning,
  canSplit,
  canClose,
  isMaximized,
  onSplit,
  onClose,
  onToggleMaximize,
}: SplitPaneHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header
      className={"wb-split-pane__header" + (isActive ? " wb-split-pane__header--active" : "")}
      data-testid={`split-pane-header-${paneId}`}
    >
      <div className="wb-split-pane__actions">
        {isRunning && <span className="wb-split-pane__running-dot" aria-label="Agent running" />}
        <DropdownMenu
          open={menuOpen}
          onOpenChange={setMenuOpen}
          onClose={() => setMenuOpen(false)}
          preferredPosition="below"
          align="right"
          ariaLabel="Panel actions"
          trigger={
            <button
              type="button"
              className="wb-split-pane__menu-btn"
              aria-label="Panel options"
              title="Panel options"
              data-testid={`split-pane-menu-${paneId}`}
              onClick={(e) => e.stopPropagation()}
            >
              <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          }
        >
          <button
            type="button"
            role="menuitem"
            className="app-dropdown__item"
            disabled={!canSplit}
            title={canSplit ? "Split panel down (Ctrl+Shift+D)" : "Maximum of 4 split panels reached"}
            onClick={() => {
              setMenuOpen(false);
              onSplit("vertical");
            }}
          >
            <span className="app-dropdown__item-icon" aria-hidden="true">
              <Rows2 size={14} strokeWidth={1.75} />
            </span>
            <span className="app-dropdown__item-label">Split Down</span>
            <span className="wb-split-pane__shortcut">Ctrl+Shift+D</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="app-dropdown__item"
            disabled={!canSplit}
            title={canSplit ? "Split panel right (Ctrl+D)" : "Maximum of 4 split panels reached"}
            onClick={() => {
              setMenuOpen(false);
              onSplit("horizontal");
            }}
          >
            <span className="app-dropdown__item-icon" aria-hidden="true">
              <Columns2 size={14} strokeWidth={1.75} />
            </span>
            <span className="app-dropdown__item-label">Split Right</span>
            <span className="wb-split-pane__shortcut">Ctrl+D</span>
          </button>

          {canClose && (
            <>
              <button
                type="button"
                role="menuitem"
                className="app-dropdown__item"
                title="Close this panel (Ctrl+W)"
                onClick={() => {
                  setMenuOpen(false);
                  onClose();
                }}
              >
                <span className="app-dropdown__item-icon" aria-hidden="true">
                  <X size={14} strokeWidth={1.75} />
                </span>
                <span className="app-dropdown__item-label">Close Panel</span>
                <span className="wb-split-pane__shortcut">Ctrl+W</span>
              </button>

              <DropdownMenuDivider />

              <button
                type="button"
                role="menuitem"
                className="app-dropdown__item"
                onClick={() => {
                  setMenuOpen(false);
                  onToggleMaximize();
                }}
              >
                <span className="app-dropdown__item-icon" aria-hidden="true">
                  {isMaximized ? (
                    <Minimize2 size={14} strokeWidth={1.75} />
                  ) : (
                    <Maximize2 size={14} strokeWidth={1.75} />
                  )}
                </span>
                <span className="app-dropdown__item-label">
                  {isMaximized ? "Restore Split Layout" : "Maximize Panel"}
                </span>
              </button>
            </>
          )}
        </DropdownMenu>
      </div>
    </header>
  );
}
