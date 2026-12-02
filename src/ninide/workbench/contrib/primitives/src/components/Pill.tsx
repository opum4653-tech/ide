/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import styles from "../styles/Pill.module.css";

export type PillTone = "neutral" | "info" | "success" | "warning" | "danger";

export interface PillProps {
  tone?: PillTone;
  children: ReactNode;
  className?: string;
}

export function Pill({ tone = "neutral", children, className }: PillProps) {
  return (
    <span className={[styles.pill, styles[`t_${tone}`], className].filter(Boolean).join(" ")}>
      {children}
    </span>
  );
}
