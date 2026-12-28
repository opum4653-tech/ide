/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import "../styles/AnimatedTabs.module.css";

export interface AnimatedTabsItem<T extends string = string> {
  id: T;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
}

export interface AnimatedTabsProps<T extends string = string> {
  items: ReadonlyArray<AnimatedTabsItem<T>>;
  activeId: T;
  onChange(id: T): void;
  className?: string;
  size?: "sm" | "md";
}

export function AnimatedTabs<T extends string>({
  items, activeId, onChange, className, size = "md",
}: AnimatedTabsProps<T>) {
  return (
    <TabsPrimitive.Root value={activeId} onValueChange={(v) => onChange(v as T)}>
      <TabsPrimitive.List
        className={`ob-tabs ${size === "sm" ? "ob-tabs--sm" : ""} ${className ?? ""}`}
      >
        {items.map((item) => {
          const isActive = item.id === activeId;
          return (
            <TabsPrimitive.Trigger
              key={item.id}
              value={item.id}
              data-tab-id={item.id}
              className={`ob-tabs__btn ${isActive ? "is-active" : ""}`}
            >
              {item.icon && <span className="ob-tabs__icon">{item.icon}</span>}
              <span className="ob-tabs__label">{item.label}</span>
              {item.badge != null && <span className="ob-tabs__badge">{item.badge}</span>}
            </TabsPrimitive.Trigger>
          );
        })}
      </TabsPrimitive.List>
    </TabsPrimitive.Root>
  );
}
