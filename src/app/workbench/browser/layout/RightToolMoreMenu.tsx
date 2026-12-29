/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Fragment, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuDivider } from "@app/primitives";
import type { RightToolMenuItem } from "./rightSidebarController";

export interface RightToolMoreMenuProps {
  items: readonly RightToolMenuItem[];
  ariaLabel?: string;
}

export function RightToolMoreMenu({
  items,
  ariaLabel = "Tool options",
}: RightToolMoreMenuProps) {
  const [open, setOpen] = useState(false);

  if (items.length === 0) return null;

  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      onClose={() => setOpen(false)}
      preferredPosition="below"
      align="right"
      ariaLabel={ariaLabel}
      trigger={
        <button
          type="button"
          className="wb-split-pane__menu-btn"
          aria-label="More options"
          aria-haspopup="menu"
          aria-expanded={open}
          title="More options"
          data-testid="right-tool-more-menu"
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      }
    >
      {items.map((item) => (
        <Fragment key={item.id}>
          {item.separatorBefore ? <DropdownMenuDivider /> : null}
          <button
            type="button"
            role="menuitem"
            className="app-dropdown__item"
            disabled={item.disabled}
            data-testid={`right-tool-menu-${item.id}`}
            onClick={() => {
              setOpen(false);
              item.onSelect();
            }}
          >
            <span className="app-dropdown__item-label">{item.label}</span>
          </button>
        </Fragment>
      ))}
    </DropdownMenu>
  );
}
