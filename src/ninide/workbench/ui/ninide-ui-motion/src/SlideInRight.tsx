 


import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";
import { slideInRight } from "./presets";
import { useReducedMotion } from "./useReducedMotion";

export interface SlideInRightProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  show?: boolean;
  delay?: number;
}

export function SlideInRight({ children, className, style, show = true, delay = 0 }: SlideInRightProps) {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(show);
  useEffect(() => {
    if (show) setMounted(true);
  }, [show]);

  if (!mounted) return null;
   
   
  const animationStyle = reduced ? {} : { ...slideInRight.style, animationDelay: `${delay}ms` };
  return (
    <div className={`${slideInRight.className} ${className ?? ""}`} style={{ ...animationStyle, ...style }}>
      {children}
    </div>
  );
}
