/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import OfficialSkeleton from "react-loading-skeleton";
import styles from "../styles/Skeleton.module.css";

export type SkeletonCardVariant =
  | "media"
  | "showcase"
  | "catalog"
  | "feature"
  | "row"
  | "project"
  | "assistant"
  | "directory";

export interface SkeletonCardProps {
  variant?: SkeletonCardVariant;
  aspectRatio?: string;
  titleWidth?: string;
  descriptionWidth?: string;
  className?: string;
}

export interface SkeletonCardGridProps {
  variant?: SkeletonCardVariant;
  count?: number;
  columns?: 2 | 3 | "auto" | "masonry";
  label?: string;
  className?: string;
}

const MASONRY_RATIOS = ["4 / 3", "1 / 1", "3 / 4", "4 / 3", "5 / 4", "3 / 4"] as const;
const TITLE_WIDTHS = ["58%", "46%", "64%", "52%", "48%", "60%"] as const;
const DESC_WIDTHS = ["88%", "76%", "92%", "70%", "84%", "68%"] as const;

export function SkeletonCard({
  variant = "showcase",
  aspectRatio = "4 / 3",
  titleWidth = TITLE_WIDTHS[0],
  descriptionWidth = DESC_WIDTHS[0],
  className,
}: SkeletonCardProps) {
  if (variant === "media") {
    return (
      <div
        className={[styles.mediaCard, className].filter(Boolean).join(" ")}
        style={{ aspectRatio }}
        aria-hidden="true"
      >
        <OfficialSkeleton
          width="100%"
          height="100%"
          borderRadius={0}
          containerClassName={styles.fillContainer}
        />
      </div>
    );
  }

  if (variant === "catalog") {
    return (
      <div
        className={[styles.catalogCard, className].filter(Boolean).join(" ")}
        aria-hidden="true"
      >
        <OfficialSkeleton width={40} height={40} borderRadius={10} containerClassName={styles.inlineContainer} />
        <div className={styles.catalogBody}>
          <OfficialSkeleton width={titleWidth} height={13} borderRadius={4} containerClassName={styles.blockContainer} />
          <OfficialSkeleton width={descriptionWidth} height={11} borderRadius={4} containerClassName={styles.blockContainer} />
        </div>
        <OfficialSkeleton width={28} height={28} borderRadius={6} containerClassName={styles.inlineContainer} />
      </div>
    );
  }

  if (variant === "feature") {
    return (
      <div
        className={[styles.featureCard, className].filter(Boolean).join(" ")}
        aria-hidden="true"
      >
        <OfficialSkeleton width={40} height={40} borderRadius={10} containerClassName={styles.inlineContainer} />
        <div className={styles.catalogBody}>
          <OfficialSkeleton width={titleWidth} height={13} borderRadius={4} containerClassName={styles.blockContainer} />
          <OfficialSkeleton width={descriptionWidth} height={11} borderRadius={4} containerClassName={styles.blockContainer} />
        </div>
        <div className={styles.rowActions}>
          <OfficialSkeleton width={42} height={26} borderRadius={6} containerClassName={styles.inlineContainer} />
          <OfficialSkeleton width={28} height={28} borderRadius={6} containerClassName={styles.inlineContainer} />
        </div>
      </div>
    );
  }

  if (variant === "project") {
    return (
      <div
        className={[styles.projectCard, className].filter(Boolean).join(" ")}
        aria-hidden="true"
      >
        <OfficialSkeleton width={40} height={40} borderRadius={10} containerClassName={styles.inlineContainer} />
        <div className={styles.catalogBody}>
          <OfficialSkeleton width={titleWidth} height={14} borderRadius={4} containerClassName={styles.blockContainer} />
          <OfficialSkeleton width={descriptionWidth} height={12} borderRadius={4} containerClassName={styles.blockContainer} />
        </div>
        <OfficialSkeleton width={28} height={28} borderRadius={8} containerClassName={styles.inlineContainer} />
      </div>
    );
  }

  if (variant === "assistant") {
    return (
      <div
        className={[styles.assistantCard, className].filter(Boolean).join(" ")}
        aria-hidden="true"
      >
        <div className={styles.assistantIdentity}>
          <OfficialSkeleton circle width={48} height={48} containerClassName={styles.inlineContainer} />
          <div className={styles.catalogBody}>
            <div className={styles.assistantNameRow}>
              <OfficialSkeleton width={118} height={14} borderRadius={4} containerClassName={styles.inlineContainer} />
              <OfficialSkeleton width={38} height={16} borderRadius={999} containerClassName={styles.inlineContainer} />
            </div>
            <OfficialSkeleton width="42%" height={11} borderRadius={4} containerClassName={styles.blockContainer} />
          </div>
        </div>
        <div className={styles.assistantDesc}>
          <OfficialSkeleton width="94%" height={12} borderRadius={4} containerClassName={styles.blockContainer} />
          <OfficialSkeleton width={descriptionWidth} height={12} borderRadius={4} containerClassName={styles.blockContainer} />
        </div>
        <OfficialSkeleton width="100%" height={34} borderRadius={8} containerClassName={styles.blockContainer} />
      </div>
    );
  }

  if (variant === "directory") {
    return (
      <div
        className={[styles.directoryCard, className].filter(Boolean).join(" ")}
        aria-hidden="true"
      >
        <div className={styles.directoryHead}>
          <OfficialSkeleton circle width={32} height={32} containerClassName={styles.inlineContainer} />
          <div className={styles.catalogBody}>
            <OfficialSkeleton width={titleWidth} height={13} borderRadius={4} containerClassName={styles.blockContainer} />
            <OfficialSkeleton width="38%" height={11} borderRadius={4} containerClassName={styles.blockContainer} />
          </div>
          <OfficialSkeleton width={56} height={18} borderRadius={999} containerClassName={styles.inlineContainer} />
        </div>
        <div className={styles.directoryMeta}>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className={styles.directoryMetaCell}>
              <OfficialSkeleton width="44%" height={10} borderRadius={3} containerClassName={styles.blockContainer} />
              <OfficialSkeleton width="72%" height={11} borderRadius={4} containerClassName={styles.blockContainer} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === "row") {
    return (
      <div
        className={[styles.rowCard, className].filter(Boolean).join(" ")}
        aria-hidden="true"
      >
        <OfficialSkeleton width={36} height={36} borderRadius={8} containerClassName={styles.inlineContainer} />
        <div className={styles.catalogBody}>
          <div className={styles.assistantNameRow}>
            <OfficialSkeleton width={124} height={13} borderRadius={4} containerClassName={styles.inlineContainer} />
            <OfficialSkeleton width={40} height={15} borderRadius={4} containerClassName={styles.inlineContainer} />
          </div>
          <OfficialSkeleton width={descriptionWidth} height={11} borderRadius={4} containerClassName={styles.blockContainer} />
          <div className={styles.rowMetaChips}>
            <OfficialSkeleton width={44} height={11} borderRadius={4} containerClassName={styles.inlineContainer} />
            <OfficialSkeleton width={44} height={11} borderRadius={4} containerClassName={styles.inlineContainer} />
          </div>
        </div>
        <div className={styles.rowActions}>
          <OfficialSkeleton width={58} height={24} borderRadius={14} containerClassName={styles.inlineContainer} />
          <OfficialSkeleton width={68} height={26} borderRadius={6} containerClassName={styles.inlineContainer} />
        </div>
      </div>
    );
  }

  return (
    <div
      className={[styles.showcaseCard, className].filter(Boolean).join(" ")}
      aria-hidden="true"
    >
      <div className={styles.showcaseMedia}>
        <OfficialSkeleton width="100%" height="100%" borderRadius={8} containerClassName={styles.fillContainer} />
      </div>
      <div className={styles.showcaseFooter}>
        <OfficialSkeleton circle width={32} height={32} containerClassName={styles.inlineContainer} />
        <div className={styles.showcaseMeta}>
          <OfficialSkeleton width={titleWidth} height={12} borderRadius={4} containerClassName={styles.blockContainer} />
          <OfficialSkeleton width={descriptionWidth} height={11} borderRadius={4} containerClassName={styles.blockContainer} />
        </div>
      </div>
    </div>
  );
}

export function SkeletonCardGrid({
  variant = "showcase",
  count = 6,
  columns = 3,
  label = "Loading items",
  className,
}: SkeletonCardGridProps) {
  const total = Math.max(1, count);
  const gridClass =
    variant === "row"
      ? styles.rowList
      : variant === "directory"
        ? `${styles.cardGrid} ${styles.cardGridDirectory}`
        : variant === "project"
          ? `${styles.cardGrid} ${styles.cardGridProject}`
          : columns === "masonry"
            ? styles.cardGridMasonry
            : columns === 2
              ? `${styles.cardGrid} ${styles.cardGridTwo}`
              : columns === "auto"
                ? `${styles.cardGrid} ${styles.cardGridAuto}`
                : styles.cardGrid;

  return (
    <div
      className={[gridClass, className].filter(Boolean).join(" ")}
      role="status"
      aria-label={label}
      aria-live="polite"
      aria-busy="true"
    >
      {Array.from({ length: total }, (_, index) => (
        <SkeletonCard
          key={index}
          variant={variant}
          aspectRatio={MASONRY_RATIOS[index % MASONRY_RATIOS.length]}
          titleWidth={TITLE_WIDTHS[index % TITLE_WIDTHS.length]}
          descriptionWidth={DESC_WIDTHS[index % DESC_WIDTHS.length]}
        />
      ))}
    </div>
  );
}
