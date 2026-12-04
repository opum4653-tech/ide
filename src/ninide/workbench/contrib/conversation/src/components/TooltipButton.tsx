/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Tooltip } from "@ninide/ui-primitives";

export interface TooltipButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> {
  tooltip: string;
  side?: "top" | "bottom";
  variant?: "default" | "primary" | "danger";
  children: ReactNode;
}

export const TooltipButton = forwardRef<HTMLButtonElement, TooltipButtonProps>(
  function TooltipButton(
    {
      tooltip,
      side = "top",
      variant = "default",
      className,
      children,
      type = "button",
      "aria-label": ariaLabel,
      ...rest
    },
    ref,
  ) {
    const variantCls = variant !== "default" ? ` tt-btn--${variant}` : "";
    return (
      <Tooltip content={tooltip} side={side} disabled={Boolean(rest.disabled)}>
        <button
          ref={ref}
          type={type}
          className={`tt-btn${variantCls}${className ? ` ${className}` : ""}`}
          aria-label={ariaLabel ?? tooltip}
          {...rest}
        >
          {children}
        </button>
      </Tooltip>
    );
  },
);

export default TooltipButton;
