/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, type ReactNode } from "react";
import "../styles/KbdHint.module.css";

export interface KbdHintProps {
   
  keys: string | ReadonlyArray<string>;
  size?: "sm" | "md";
  className?: string;
}

function normalizeKey(key: string): string {
  if (key === "Cmd" || key === "cmd") return "⌘";
  if (key === "Ctrl" || key === "ctrl") return "⌃";
  if (key === "Alt" || key === "alt") return "⌥";
  if (key === "Shift" || key === "shift") return "⇧";
  if (key === "Enter" || key === "Return") return "↵";
  if (key === "Esc" || key === "Escape") return "Esc";
  return key;
}

export const KbdHint = memo(function KbdHint({ keys, size = "sm", className }: KbdHintProps) {
  const list = Array.isArray(keys) ? keys : [keys];
  return (
    <span className={`ob-kbd ${size === "md" ? "ob-kbd--md" : ""} ${className ?? ""}`}>
      {list.map((k, i) => (
        <kbd key={i} className="ob-kbd__key">
          {normalizeKey(k)}
        </kbd>
      ))}
    </span>
  );
});
