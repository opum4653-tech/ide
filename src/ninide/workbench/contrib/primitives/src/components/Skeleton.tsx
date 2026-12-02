/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/*---------------------------------------------------------------------------------------------
 *  File: src/ninide/workbench/ui/ninide-ui-primitives/src/components/Skeleton.tsx
 *  Role: Official skeleton-loading primitives backed by `react-loading-skeleton`.
 *  Consumers: every `ui-*` package that renders a loading placeholder.
 *  Integration: re-exports the upstream library unchanged (so the official API and animation
 *               stay intact) and adds layout-matched skeleton shapes for the workbench shell.
 *               The upstream stylesheet is imported here so it is bundled with the module that
 *               actually renders skeletons rather than being dropped as a bare side-effect import.
 *--------------------------------------------------------------------------------------------*/

import OfficialSkeleton, {
  SkeletonTheme as OfficialSkeletonTheme,
  type SkeletonProps as OfficialSkeletonProps,
} from "react-loading-skeleton";

import "react-loading-skeleton/dist/skeleton.css";

import styles from "../styles/Skeleton.module.css";

export const Skeleton = OfficialSkeleton;
export const SkeletonTheme = OfficialSkeletonTheme;
export type SkeletonProps = OfficialSkeletonProps;

/**
 * Shape presets that mirror the real workbench surfaces. Each one is a small
 * composition of the official `<Skeleton>` so the shimmer animation comes from
 * the library, never from hand-written keyframes.
 */
export type SkeletonShape =
  | "text"
  | "title"
  | "avatar"
  | "chip"
  | "card"
  | "list-item"
  | "panel"
  | "table-row"
  | "chart";

export interface SkeletonShapeProps {
  /** Which workbench shape to imitate. */
  shape?: SkeletonShape;
  /** Number of repetitions for repeating shapes (list rows, table rows). */
  count?: number;
  /** Extra class applied to each rendered skeleton block. */
  className?: string;
  /** Extra class applied to the wrapping container. */
  containerClassName?: string;
}

// Pixel widths, not percentages: the library's base style is `width: 100%` with
// `flex-basis: auto`, so a percentage width inside a flex row collapses to zero.
const TEXT_WIDTHS = [248, 208, 232, 168, 224] as const;

function TextBlock({
  width,
  height,
  radius,
}: {
  width: string | number;
  height: number;
  radius: number;
}) {
  return <Skeleton width={width} height={height} borderRadius={radius} />;
}

/**
 * Renders a skeleton block shaped like the given workbench element.
 *
 * The animation itself is the upstream `react-loading-skeleton` shimmer; this
 * component only decides the geometry so the placeholder matches the layout
 * that is about to be painted.
 */
export function SkeletonShapeBlock({
  shape = "text",
  count = 1,
  className,
  containerClassName,
}: SkeletonShapeProps) {
  const rows = Math.max(1, count);

  if (shape === "title") {
    return (
      <div className={containerClassName}>
        <TextBlock width="42%" height={22} radius={6} />
      </div>
    );
  }

  if (shape === "avatar") {
    return (
      <div className={containerClassName}>
        <Skeleton circle width={28} height={28} />
      </div>
    );
  }

  if (shape === "chip") {
    return (
      <div className={containerClassName}>
        <Skeleton width={72} height={22} borderRadius={999} />
      </div>
    );
  }

  if (shape === "card") {
    return (
      <div className={containerClassName}>
        <Skeleton borderRadius={12} height={148} />
      </div>
    );
  }

  if (shape === "list-item") {
    return (
      <div className={containerClassName}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles["skeleton-shape__list-item"]}>
            <Skeleton circle width={22} height={22} />
            <div className={styles["skeleton-shape__list-item-body"]}>
              <TextBlock width={TEXT_WIDTHS[i % TEXT_WIDTHS.length]} height={12} radius={4} />
              <TextBlock width="52%" height={10} radius={4} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (shape === "table-row") {
    return (
      <div className={containerClassName}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles["skeleton-shape__table-row"]}>
            <TextBlock width="28%" height={11} radius={4} />
            <TextBlock width="18%" height={11} radius={4} />
            <TextBlock width="14%" height={11} radius={4} />
          </div>
        ))}
      </div>
    );
  }

  if (shape === "chart") {
    return (
      <div className={containerClassName}>
        <Skeleton borderRadius={10} height={180} />
      </div>
    );
  }

  if (shape === "panel") {
    return (
      <div className={containerClassName}>
        <TextBlock width="38%" height={18} radius={6} />
        {Array.from({ length: rows }, (_, i) => (
          <TextBlock key={i} width={TEXT_WIDTHS[i % TEXT_WIDTHS.length]} height={12} radius={4} />
        ))}
      </div>
    );
  }

  return (
    <div className={containerClassName}>
      {Array.from({ length: rows }, (_, i) => (
        <TextBlock key={i} width={TEXT_WIDTHS[i % TEXT_WIDTHS.length]} height={12} radius={4} />
      ))}
    </div>
  );
}
