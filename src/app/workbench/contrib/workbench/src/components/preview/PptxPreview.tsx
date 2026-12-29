/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SkeletonCard } from "@app/primitives";
import { cx } from "../../controller/cx";
import { decodeDataUrl, toArrayBuffer } from "../../controller/officePreview";
import { loadPptxPreview, type PptxPreviewer } from "../../controller/officePreviewLoader";
import styles from "../../styles/OfficePreview.module.css";

const FALLBACK_STAGE_WIDTH = 960;

type Phase = "loading" | "ready" | "error";

export interface PptxPreviewProps {
  filename: string;
   
  content: string;
   
  fallback: ReactNode;
  className?: string;
}

export function PptxPreview({ filename, content, fallback, className }: PptxPreviewProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("loading");

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    let cancelled = false;
    let previewer: PptxPreviewer | null = null;
    setPhase("loading");
    node.replaceChildren();
    void (async () => {
      try {
        const mod = await loadPptxPreview();
        const bytes = decodeDataUrl(content);
        if (cancelled) return;
        const width = node.clientWidth || FALLBACK_STAGE_WIDTH;
        previewer = mod.init(node, {
          width,
          height: Math.round((width * 9) / 16),
          mode: "list",
        });
        await previewer.preview(toArrayBuffer(bytes));
        if (cancelled) return;
        setPhase("ready");
      } catch {
        if (cancelled) return;
        node.replaceChildren();
        setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
      try {
        previewer?.destroy?.();
      } catch {
         
      }
    };
  }, [content]);

  if (phase === "error") return <>{fallback}</>;

  return (
    <div
      className={cx("file-preview", "file-preview--pptx", styles.root, className)}
      data-office-kind="pptx"
    >
      <div className={cx("file-preview__head", styles.head)}>
        <span className={cx("file-preview__name", styles.name)}>{filename}</span>
        <span className={cx("file-preview__kind", styles.kind)}>PPTX</span>
      </div>
      <div className={cx("file-preview__pptx-scroll", styles.scroll)}>
        {phase === "loading" ? (
          <div className={styles.loading} role="status" aria-busy="true" aria-label="Loading presentation">
            <SkeletonCard variant="media" aspectRatio="16 / 9" />
          </div>
        ) : null}
        <div className={styles.pptxBody}>
          <div
            ref={stageRef}
            className={styles.pptxStage}
            data-testid="office-preview-body"
          />
        </div>
      </div>
    </div>
  );
}
