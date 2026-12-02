/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  forwardRef,
  type CSSProperties,
  type ComponentType,
  type Ref,
} from "react";

export type IconSize = "sm" | "md" | "lg" | "xl";

export const SIZE_MAP: Record<IconSize, number> = {
  sm: 14,
  md: 16,
  lg: 20,
  xl: 24,
};

export interface IconAsset {
  url: string;
  themable?: boolean;
  alt?: string;
}

export interface IconComponentProps extends Record<string, any> {
  ref?: Ref<SVGSVGElement>;
  size?: IconSize | number;
  width?: number | string;
  height?: number | string;
  color?: string;
  spin?: boolean;
  rotate?: number;
  strokeWidth?: number | string;
  className?: string;
  style?: CSSProperties;
  active?: boolean;
  children?: React.ReactNode;
}

function resolveSize(size: IconSize | number | string | undefined) {
  if (size === undefined || size === null) return undefined;
  if (typeof size === "number") return size;
  if (typeof size === "string" && size in SIZE_MAP) return SIZE_MAP[size as IconSize];
  return size;
}

export const Icon = forwardRef<SVGSVGElement, IconComponentProps>(function Icon(props, ref) {
  const {
    component,
    size = "md",
    width,
    height,
    color,
    spin,
    rotate,
    strokeWidth,
    className,
    style,
    children,
    active: _active,
    ...rest
  } = props as IconComponentProps & { component?: ComponentType<any> | IconAsset };

  const resolvedW = resolveSize(width ?? size);
  const resolvedH = resolveSize(height ?? size);

  const merged: CSSProperties = {
    ...(color ? { color } : null),
    ...(rotate && !spin ? { transform: `rotate(${rotate}deg)` } : null),
    ...style,
  };

  const cls = ["wb-icon", spin ? "wb-icon--spin" : "", className]
    .filter(Boolean)
    .join(" ");

  if (component && typeof component === "object" && "url" in component) {
    const { url, themable, alt } = component;
    const imgClass = [cls, themable ? "wb-icon--themable" : ""]
      .filter(Boolean)
      .join(" ");
    return (
      <img
        ref={ref as Ref<HTMLImageElement>}
        src={url}
        alt={alt ?? ""}
        aria-hidden={alt ? undefined : true}
        width={resolvedW as any}
        height={resolvedH as any}
        className={imgClass}
        style={merged}
        draggable={false}
      />
    );
  }

  if (component) {
    const Comp = component as ComponentType<any>;
    return (
      <Comp
        ref={ref}
        width={resolvedW as any}
        height={resolvedH as any}
        className={cls}
        style={merged}
        aria-hidden={true}
        {...(strokeWidth !== undefined ? { strokeWidth } : null)}
        {...rest}
      >
        {children}
      </Comp>
    );
  }

  return (
    <svg
      ref={ref}
      width={resolvedW as any}
      height={resolvedH as any}
      className={cls}
      style={merged}
      aria-hidden={true}
      xmlns="http://www.w3.org/2000/svg"
      {...rest}
    >
      {children}
    </svg>
  );
});

export interface CreateIconDefaults {
  size?: IconSize | number;
  strokeWidth?: number | string;
  color?: string;
  activeAsset?: ComponentType<any> | IconAsset;
}

export function createIcon(
  asset: ComponentType<any> | IconAsset,
  defaults?: CreateIconDefaults
) {
  const GeneratedIcon = forwardRef<SVGSVGElement, IconComponentProps>(
    function GeneratedIcon(props, ref) {
      const { active, ...rest } = props;
      const resolvedAsset =
        active && defaults?.activeAsset ? defaults.activeAsset : asset;
      return (
        <Icon
          ref={ref}
          component={resolvedAsset as any}
          size={props.size ?? defaults?.size}
          strokeWidth={props.strokeWidth ?? defaults?.strokeWidth}
          color={props.color ?? defaults?.color}
          {...rest}
        />
      );
    }
  );
  return GeneratedIcon;
}
