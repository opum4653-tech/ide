/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/*---------------------------------------------------------------------------------------------
 *  File: src/app/workbench/contrib/ui/primitives/src/components/Skeleton.tsx
 *  Role: Official skeleton-loading primitives backed by `react-loading-skeleton`.
 *  Consumers: every contrib package that renders a loading placeholder.
 *  Integration: The upstream `react-loading-skeleton/dist/skeleton.css` stylesheet is imported
 *               once at the top of `globals.css` so theme tokens and specificity stay deterministic
 *               across code-split chunks in both Light Mode and Dark Mode.
 *--------------------------------------------------------------------------------------------*/

import OfficialSkeleton, {
  SkeletonTheme as OfficialSkeletonTheme,
  type SkeletonProps as OfficialSkeletonProps,
} from "react-loading-skeleton";

import styles from "../styles/Skeleton.module.css";

export const Skeleton = OfficialSkeleton;
export const SkeletonTheme = OfficialSkeletonTheme;
export type SkeletonProps = OfficialSkeletonProps;
export {
  SkeletonCard,
  SkeletonCardGrid,
  type SkeletonCardProps,
  type SkeletonCardGridProps,
  type SkeletonCardVariant,
} from "./SkeletonCard";

export type SkeletonShape =
  | "text"
  | "title"
  | "avatar"
  | "chip"
  | "card"
  | "list-item"
  | "entry-list"
  | "accordion-list"
  | "panel"
  | "table-row"
  | "chart"
  | "chat-thread"
  | "settings-group"
  | "settings-rows"
  | "diff-lines"
  | "preview-page"
  | "sheet-grid";

export interface SkeletonShapeProps {
  shape?: SkeletonShape;
  count?: number;
  className?: string;
  containerClassName?: string;
}

const TEXT_WIDTHS = [248, 208, 232, 168, 224] as const;
const DIFF_WIDTHS = ["72%", "54%", "88%", "40%", "66%", "92%", "50%", "78%", "35%", "82%", "60%", "48%"] as const;

function TextBlock({
  width,
  height,
  radius,
  className,
}: {
  width: string | number;
  height: number;
  radius: number;
  className?: string;
}) {
  return (
    <Skeleton
      width={width}
      height={height}
      borderRadius={radius}
      className={className}
      containerClassName={styles.blockContainer}
    />
  );
}

export function SkeletonShapeBlock({
  shape = "text",
  count = 1,
  className,
  containerClassName,
}: SkeletonShapeProps) {
  const rows = Math.max(1, count);

  if (shape === "title") {
    return (
      <div className={containerClassName} aria-hidden="true">
        <TextBlock width="42%" height={22} radius={6} className={className} />
      </div>
    );
  }

  if (shape === "avatar") {
    return (
      <div className={containerClassName} aria-hidden="true">
        <Skeleton circle width={28} height={28} className={className} containerClassName={styles.inlineContainer} />
      </div>
    );
  }

  if (shape === "chip") {
    return (
      <div className={containerClassName} aria-hidden="true">
        <Skeleton width={72} height={22} borderRadius={999} className={className} containerClassName={styles.inlineContainer} />
      </div>
    );
  }

  if (shape === "card") {
    return (
      <div className={containerClassName} aria-hidden="true">
        <Skeleton borderRadius={8} height={148} className={className} containerClassName={styles.blockContainer} />
      </div>
    );
  }

  if (shape === "list-item") {
    return (
      <div className={containerClassName} aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles.listItem}>
            <Skeleton circle width={22} height={22} className={className} containerClassName={styles.inlineContainer} />
            <div className={styles.listItemBody}>
              <TextBlock width={TEXT_WIDTHS[i % TEXT_WIDTHS.length]} height={12} radius={4} className={className} />
              <TextBlock width="52%" height={10} radius={4} className={className} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (shape === "entry-list") {
    return (
      <div className={[styles.rowList, containerClassName].filter(Boolean).join(" ")} aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles.entryRow}>
            <div className={styles.listItemBody}>
              <TextBlock width={i % 2 === 0 ? "44%" : "56%"} height={12} radius={4} className={className} />
              <TextBlock width={i % 2 === 0 ? "72%" : "64%"} height={10} radius={4} className={className} />
            </div>
            <Skeleton width={64} height={22} borderRadius={6} className={className} containerClassName={styles.inlineContainer} />
          </div>
        ))}
      </div>
    );
  }

  if (shape === "accordion-list") {
    return (
      <div
        className={[styles.rowList, containerClassName].filter(Boolean).join(" ")}
        role="status"
        aria-label="Loading templates"
        aria-live="polite"
        aria-busy="true"
      >
        <div className={styles.accordionTabs} aria-hidden="true">
          {[82, 92, 76, 88].map((w, i) => (
            <Skeleton key={i} width={w} height={30} borderRadius={999} className={className} containerClassName={styles.inlineContainer} />
          ))}
        </div>
        {Array.from({ length: Math.max(3, rows) }, (_, i) => (
          <div key={i} className={styles.accordionRow} aria-hidden="true">
            <div className={styles.accordionLeft}>
              <Skeleton width={20} height={20} borderRadius={6} className={className} containerClassName={styles.inlineContainer} />
              <TextBlock width={i % 2 === 0 ? "34%" : "42%"} height={14} radius={4} className={className} />
            </div>
            <Skeleton width={18} height={18} borderRadius={4} className={className} containerClassName={styles.inlineContainer} />
          </div>
        ))}
      </div>
    );
  }

  if (shape === "table-row") {
    return (
      <div className={containerClassName} aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles.tableRow}>
            <TextBlock width="78%" height={11} radius={4} className={className} />
            <TextBlock width="64%" height={11} radius={4} className={className} />
            <TextBlock width="52%" height={11} radius={4} className={className} />
          </div>
        ))}
      </div>
    );
  }

  if (shape === "chart") {
    return (
      <div className={containerClassName} aria-hidden="true">
        <Skeleton borderRadius={10} height={180} className={className} containerClassName={styles.blockContainer} />
      </div>
    );
  }

  if (shape === "chat-thread") {
    const turns = Math.max(1, Math.min(rows, 4));
    return (
      <div
        className={[styles.chatThread, containerClassName].filter(Boolean).join(" ")}
        role="status"
        aria-label="Loading conversation"
        aria-live="polite"
        aria-busy="true"
      >
        {Array.from({ length: turns }, (_, turn) => (
          <div key={turn} className={styles.rowList} aria-hidden="true">
            <div className={styles.chatUserRow}>
              <div className={styles.chatUserBubble}>
                <Skeleton
                  width="100%"
                  height={turn % 2 === 0 ? 40 : 54}
                  borderRadius={8}
                  className={className}
                  containerClassName={styles.blockContainer}
                />
              </div>
            </div>
            <div className={styles.chatAssistantRow}>
              <div className={styles.chatAssistantBody}>
                <TextBlock width="90%" height={14} radius={4} className={className} />
                <TextBlock width="96%" height={14} radius={4} className={className} />
                <TextBlock width="84%" height={14} radius={4} className={className} />
                <TextBlock width={turn % 2 === 0 ? "58%" : "68%"} height={14} radius={4} className={className} />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (shape === "settings-group") {
    return (
      <div
        className={[styles.settingsLayout, containerClassName].filter(Boolean).join(" ")}
        role="status"
        aria-label="Loading settings"
        aria-live="polite"
        aria-busy="true"
      >
        <div className={styles.settingsNav} aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton
              key={i}
              width={i === 0 ? "78%" : "68%"}
              height={28}
              borderRadius={6}
              className={className}
              containerClassName={styles.blockContainer}
            />
          ))}
        </div>
        <div className={styles.settingsPanel} aria-hidden="true">
          <Skeleton width="28%" height={20} borderRadius={6} className={className} containerClassName={styles.blockContainer} />
          <div className={`${styles.settingsGroup} ${styles.settingsGroupPage}`}>
            {Array.from({ length: Math.max(2, rows) }, (_, i) => (
              <div key={i} className={styles.settingsRow}>
                <div className={styles.settingsRowInfo}>
                  <Skeleton width="34%" height={13} borderRadius={4} className={className} containerClassName={styles.blockContainer} />
                  <Skeleton width="66%" height={11} borderRadius={4} className={className} containerClassName={styles.blockContainer} />
                </div>
                <Skeleton width={92} height={28} borderRadius={6} className={className} containerClassName={styles.inlineContainer} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (shape === "settings-rows") {
    return (
      <div
        className={[styles.settingsGroup, containerClassName].filter(Boolean).join(" ")}
        role="status"
        aria-label="Loading section"
        aria-live="polite"
        aria-busy="true"
      >
        {Array.from({ length: Math.max(2, rows) }, (_, i) => (
          <div key={i} className={styles.settingsRow} aria-hidden="true">
            <div className={styles.settingsRowInfo}>
              <Skeleton
                width={i % 2 === 0 ? "34%" : "42%"}
                height={13}
                borderRadius={4}
                className={className}
                containerClassName={styles.blockContainer}
              />
              <Skeleton
                width={i % 2 === 0 ? "66%" : "58%"}
                height={11}
                borderRadius={4}
                className={className}
                containerClassName={styles.blockContainer}
              />
            </div>
            <Skeleton width={92} height={28} borderRadius={6} className={className} containerClassName={styles.inlineContainer} />
          </div>
        ))}
      </div>
    );
  }

  if (shape === "preview-page") {
    return (
      <div
        className={[styles.previewPage, containerClassName].filter(Boolean).join(" ")}
        role="status"
        aria-label="Loading preview"
        aria-live="polite"
        aria-busy="true"
      >
        <div className={styles.previewPageInner} aria-hidden="true">
          <Skeleton width="44%" height={20} borderRadius={6} className={className} containerClassName={styles.blockContainer} />
          {Array.from({ length: Math.max(3, rows) }, (_, i) => (
            <Skeleton
              key={i}
              width={i % 4 === 3 ? "62%" : i % 2 === 0 ? "96%" : "88%"}
              height={12}
              borderRadius={4}
              className={className}
              containerClassName={styles.blockContainer}
            />
          ))}
        </div>
      </div>
    );
  }

  if (shape === "sheet-grid") {
    return (
      <div
        className={[styles.sheetGrid, containerClassName].filter(Boolean).join(" ")}
        role="status"
        aria-label="Loading spreadsheet"
        aria-live="polite"
        aria-busy="true"
      >
        {Array.from({ length: Math.max(4, rows) }, (_, r) => (
          <div key={r} className={styles.sheetRow} aria-hidden="true">
            <Skeleton width="100%" height={r === 0 ? 22 : 18} borderRadius={3} className={className} containerClassName={styles.blockContainer} />
            <Skeleton width="100%" height={r === 0 ? 22 : 18} borderRadius={3} className={className} containerClassName={styles.blockContainer} />
            <Skeleton width="100%" height={r === 0 ? 22 : 18} borderRadius={3} className={className} containerClassName={styles.blockContainer} />
            <Skeleton width="100%" height={r === 0 ? 22 : 18} borderRadius={3} className={className} containerClassName={styles.blockContainer} />
          </div>
        ))}
      </div>
    );
  }

  if (shape === "diff-lines") {
    return (
      <div
        className={[styles.diffLines, containerClassName].filter(Boolean).join(" ")}
        role="status"
        aria-label="Loading diff"
        aria-live="polite"
        aria-busy="true"
      >
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles.diffRow} aria-hidden="true">
            <Skeleton width="100%" height={11} borderRadius={3} className={className} containerClassName={styles.blockContainer} />
            <Skeleton width="100%" height={11} borderRadius={3} className={className} containerClassName={styles.blockContainer} />
            <Skeleton
              width={DIFF_WIDTHS[i % DIFF_WIDTHS.length]}
              height={11}
              borderRadius={3}
              className={className}
              containerClassName={styles.blockContainer}
            />
          </div>
        ))}
      </div>
    );
  }

  if (shape === "panel") {
    return (
      <div className={[styles.rowList, containerClassName].filter(Boolean).join(" ")} aria-hidden="true">
        <TextBlock width="38%" height={18} radius={6} className={className} />
        {Array.from({ length: rows }, (_, i) => (
          <TextBlock key={i} width={TEXT_WIDTHS[i % TEXT_WIDTHS.length]} height={12} radius={4} className={className} />
        ))}
      </div>
    );
  }

  return (
    <div className={[styles.rowList, containerClassName].filter(Boolean).join(" ")} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <TextBlock key={i} width={TEXT_WIDTHS[i % TEXT_WIDTHS.length]} height={12} radius={4} className={className} />
      ))}
    </div>
  );
}
