/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { forwardRef, type ReactNode } from "react";
import styles from "../styles/ToolbarButton.module.css";

export interface ToolbarButtonProps {
  label: string;
   
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
   
  shortcut?: string;
  className?: string;
}

export const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(
  function ToolbarButton(
    { label, children, active, disabled, onClick, shortcut, className },
    ref,
  ) {
    const tip = shortcut ? `${label} (${shortcut})` : label;
    return (
      <button
        ref={ref}
        type="button"
        className={[styles.button, active ? styles.active : "", className]
          .filter(Boolean)
          .join(" ")}
        aria-label={label}
        aria-pressed={active}
        title={tip}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
      >
        {children}
      </button>
    );
  },
);
