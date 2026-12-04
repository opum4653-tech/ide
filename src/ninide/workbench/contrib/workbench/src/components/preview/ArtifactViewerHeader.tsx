/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import {
  ArtifactBreadcrumb,
  type ArtifactBreadcrumbSegment,
} from "./ArtifactBreadcrumb";
import { cx } from "../../controller/cx";
import { ViewerToolbar, type ViewerToolbarProps } from "./ViewerToolbar";
import styles from "../../styles/ArtifactViewerHeader.module.css";

export type ArtifactViewerStatusTone =
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "danger";

export interface ArtifactViewerStatus {
  label: string;
  tone?: ArtifactViewerStatusTone;
  title?: string;
}

export interface ArtifactViewerHeaderProps {
   
  segments: ArtifactBreadcrumbSegment[];
  maxVisible?: number;
   
  status?: ArtifactViewerStatus;
   
  meta?: ReactNode;
   
  toolbar?: ViewerToolbarProps;
  className?: string;
}

export function ArtifactViewerHeader({
  segments,
  maxVisible,
  status,
  meta,
  toolbar,
  className,
}: ArtifactViewerHeaderProps) {
  const tone = status?.tone ?? "neutral";
  return (
    <div
      className={cx("artifact-viewer-header", styles.root, className)}
      data-status-tone={status ? tone : undefined}
    >
      <div className={styles.left}>
        <ArtifactBreadcrumb
          segments={segments}
          maxVisible={maxVisible}
          className={styles.breadcrumb}
        />
      </div>
      <div className={styles.right}>
        {meta ? <span className={styles.meta}>{meta}</span> : null}
        {status ? (
          <span
            className={cx(styles.chip, styles[tone])}
            title={status.title ?? status.label}
          >
            {status.label}
          </span>
        ) : null}
        {toolbar ? <ViewerToolbar {...toolbar} className={styles.toolbar} /> : null}
      </div>
    </div>
  );
}
