/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { RefreshCwIcon } from "../icons";
import { Button, type ButtonSize, type ButtonVariant } from "./Button";
import { DEFAULT_REFRESH_SPIN_MS, useRefreshSpin } from "../controller/refreshSpin";
import styles from "../styles/RefreshButton.module.css";

export type RefreshButtonVariant = "icon" | "unstyled" | Extract<ButtonVariant, "secondary" | "ghost" | "primary">;

export interface RefreshButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  onRefresh?: () => void | Promise<unknown>;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  loading?: boolean;
  minSpinMs?: number;
  iconSize?: number | "sm" | "md";
  iconStrokeWidth?: number;
  iconClassName?: string;
  variant?: RefreshButtonVariant;
  size?: ButtonSize;
  children?: ReactNode;
}

export const RefreshButton = forwardRef<HTMLButtonElement, RefreshButtonProps>(function RefreshButton(
  {
    onRefresh,
    onClick,
    loading = false,
    minSpinMs = DEFAULT_REFRESH_SPIN_MS,
    iconSize = 13,
    iconStrokeWidth,
    iconClassName,
    variant = "icon",
    size = "sm",
    disabled = false,
    className,
    children,
    ...rest
  },
  ref,
) {
  const { spinning, trigger } = useRefreshSpin({ loading, minSpinMs });

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (disabled || spinning) return;
    if (onRefresh) {
      trigger(() => {
        onClick?.(event);
        return onRefresh();
      });
      return;
    }
    trigger(() => {
      onClick?.(event);
    });
  };

  const iconCls = [styles.icon, spinning ? styles.iconSpin : "", iconClassName ?? ""]
    .filter(Boolean)
    .join(" ");

  const iconNode = (
    <RefreshCwIcon
      size={iconSize}
      {...(iconStrokeWidth !== undefined ? { strokeWidth: iconStrokeWidth } : {})}
      className={iconCls}
      aria-hidden="true"
    />
  );

  if (variant === "secondary" || variant === "ghost" || variant === "primary") {
    return (
      <Button
        {...rest}
        ref={ref}
        type={rest.type ?? "button"}
        variant={variant}
        size={size}
        leadingIcon={iconNode}
        disabled={disabled || spinning}
        aria-busy={spinning || undefined}
        data-spinning={spinning ? "true" : "false"}
        className={className}
        onClick={handleClick}
      >
        {children}
      </Button>
    );
  }

  const btnCls =
    variant === "unstyled"
      ? className
      : [styles.iconBtn, className ?? ""].filter(Boolean).join(" ");

  return (
    <button
      {...rest}
      ref={ref}
      type={rest.type ?? "button"}
      disabled={disabled || spinning}
      aria-busy={spinning || undefined}
      data-spinning={spinning ? "true" : "false"}
      className={btnCls}
      onClick={handleClick}
    >
      {iconNode}
      {children}
    </button>
  );
});
