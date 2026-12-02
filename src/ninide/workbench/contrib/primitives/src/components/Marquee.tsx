/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useState, type ReactNode, Children } from "react";
import "../styles/Marquee.module.css";

export interface MarqueeProps {
  children: ReactNode;
   
  speed?: number;
   
  pauseOnHover?: boolean;
  className?: string;
}

export const Marquee = memo(function Marquee({ children, speed = 40, pauseOnHover = true, className }: MarqueeProps) {
  const [count, setCount] = useState(2);
  useEffect(() => {
    const childArr = Children.toArray(children);
    setCount(Math.max(2, Math.ceil(120 / Math.max(childArr.length, 1))));
  }, [children]);

  const duration = `${Math.max(8, 200 / Math.max(speed, 1))}s`;

  return (
    <div className={`ob-marquee ${pauseOnHover ? "ob-marquee--hover-pause" : ""} ${className ?? ""}`}>
      <div className="ob-marquee__track" style={{ animationDuration: duration }}>
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="ob-marquee__group">{children}</div>
        ))}
      </div>
    </div>
  );
});
