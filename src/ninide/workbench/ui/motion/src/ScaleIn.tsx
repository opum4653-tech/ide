/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";
import { scaleIn } from "./presets";
import { useReducedMotion } from "./useReducedMotion";

export interface ScaleInProps {
  children: ReactNode;
  delay?: number;
  className?: string;
  style?: CSSProperties;
   
  show?: boolean;
}

export function ScaleIn({ children, delay = 0, className, style, show = true }: ScaleInProps) {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(show);
  useEffect(() => {
    if (show) setMounted(true);
  }, [show]);

  if (!mounted) return null;

  const animationStyle = reduced ? {} : { ...scaleIn.style, animationDelay: `${delay}ms` };
  return (
    <div className={`${scaleIn.className} ${className ?? ""}`} style={{ ...animationStyle, ...style }}>
      {children}
    </div>
  );
}
