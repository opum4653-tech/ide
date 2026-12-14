/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { ReactElement, ReactNode } from "react";

export interface TooltipProps {
  content: string | null | undefined;
  side?: "top" | "bottom";
  delayMs?: number;
  disabled?: boolean;
  children: ReactElement;
}

/** Official theme-aware floating tooltip primitive backed by `@radix-ui/react-tooltip`. */
export function Tooltip({
  content,
  side = "top",
  delayMs = 280,
  disabled = false,
  children,
}: TooltipProps) {
  const text = typeof content === "string" ? content.trim() : "";

  if (disabled || !text) {
    return children as ReactNode;
  }

  return (
    <TooltipPrimitive.Provider delayDuration={delayMs} skipDelayDuration={120}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            sideOffset={6}
            collisionPadding={8}
            className="wb-tooltip wb-tooltip-pop"
          >
            {text}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
