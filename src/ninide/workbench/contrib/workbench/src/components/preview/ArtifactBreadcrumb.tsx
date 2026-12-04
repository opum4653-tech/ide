/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { localize } from "@ninide/nls";
import { ChevronRightIcon } from "@ninide/ui-primitives/icons";
import { cx } from "../../controller/cx";
import styles from "../../styles/ArtifactBreadcrumb.module.css";

export interface ArtifactBreadcrumbSegment {
   
  label: string;
   
  icon?: ReactNode;
   
  onClick?: () => void;
   
  title?: string;
}

export interface ArtifactBreadcrumbProps {
  segments: ArtifactBreadcrumbSegment[];

  maxVisible?: number;
   
  ariaLabel?: string;
  className?: string;
}

interface CrumbItem {
  key: string;
  kind: "segment" | "gap";
  segment?: ArtifactBreadcrumbSegment;
   
  hiddenLabels?: string[];
   
  expanded?: boolean;
  isLast?: boolean;
}

export function buildBreadcrumbItems(
  segments: ArtifactBreadcrumbSegment[],
  maxVisible: number,
  expanded = false,
): CrumbItem[] {
  const total = segments.length;
  const toItem = (segment: ArtifactBreadcrumbSegment, index: number): CrumbItem => ({
    key: `${index}:${segment.label}`,
    kind: "segment",
    segment,
    isLast: index === total - 1,
  });

  if (total <= maxVisible || maxVisible < 2) return segments.map(toItem);

  const tailCount = maxVisible - 1;
  const hiddenEnd = total - tailCount;
  const hidden = segments.slice(1, hiddenEnd);
  const head = toItem(segments[0], 0);
  const gap: CrumbItem = {
    key: "__gap",
    kind: "gap",
    hiddenLabels: hidden.map((segment) => segment.label),
    expanded,
  };
  const tail = segments
    .slice(hiddenEnd)
    .map((segment, offset) => toItem(segment, hiddenEnd + offset));
  if (!expanded) return [head, gap, ...tail];
  const middle = hidden.map((segment, offset) => toItem(segment, offset + 1));
  return [head, gap, ...middle, ...tail];
}

export function ArtifactBreadcrumb({
  segments,
  maxVisible = 4,
  ariaLabel,
  className,
}: ArtifactBreadcrumbProps) {
  const [revealed, setRevealed] = useState(false);

  const signature = useMemo(
    () => segments.map((segment) => segment.label).join("\u0000"),
    [segments],
  );
  useEffect(() => {
    setRevealed(false);
  }, [signature]);

  if (!segments || segments.length === 0) return null;

  const items = buildBreadcrumbItems(segments, maxVisible, revealed);

  return (
    <nav
      aria-label={ariaLabel ?? localize("workbench.breadcrumb.aria", "Breadcrumb")}
      className={cx("artifact-breadcrumb", styles.root, className)}
    >
      <ol className={styles.list}>
        {items.map((item, index) => (
          <li key={item.key} className={styles.item}>
            {index > 0 ? (
              <ChevronRightIcon size="sm" className={styles.separator} aria-hidden="true" />
            ) : null}
            {item.kind === "gap" ? (
              <button
                type="button"
                className={cx(styles.crumb, styles.gap)}
                aria-label={
                  item.expanded
                    ? localize("workbench.breadcrumb.collapse", "Collapse path")
                    : localize("workbench.breadcrumb.expand", "Expand {0} collapsed path segments", item.hiddenLabels?.length ?? 0)
                }
                aria-expanded={Boolean(item.expanded)}
                title={
                  item.expanded ? localize("workbench.breadcrumb.collapse", "Collapse path") : (item.hiddenLabels ?? []).join(" / ")
                }
                onClick={() => setRevealed((value) => !value)}
              >
                …
              </button>
            ) : item.isLast ? (
              <span
                className={cx(styles.crumb, styles.leaf)}
                aria-current="page"
                title={item.segment?.title ?? item.segment?.label}
              >
                {item.segment?.icon ? (
                  <span className={styles.icon}>{item.segment.icon}</span>
                ) : null}
                <span className={styles.label}>{item.segment?.label}</span>
              </span>
            ) : (
              <CrumbBody segment={item.segment as ArtifactBreadcrumbSegment} />
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function CrumbBody({ segment }: { segment: ArtifactBreadcrumbSegment }) {
  const inner = (
    <>
      {segment.icon ? <span className={styles.icon}>{segment.icon}</span> : null}
      <span className={styles.label}>{segment.label}</span>
    </>
  );
  if (!segment.onClick) {
    return (
      <span className={cx(styles.crumb, styles.plain)} title={segment.title ?? segment.label}>
        {inner}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={styles.crumb}
      title={segment.title ?? segment.label}
      onClick={segment.onClick}
    >
      {inner}
    </button>
  );
}
