/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Skeleton } from "@ninide/ui-primitives";
import { cx } from "../../controller/cx";
import { decodeDataUrl, toArrayBuffer } from "../../controller/officePreview";
import { loadDocxPreview } from "../../controller/officePreviewLoader";
import styles from "../../styles/OfficePreview.module.css";

type Phase = "loading" | "ready" | "error";

export interface DocxPreviewProps {
  filename: string;
   
  content: string;
   
  fallback: ReactNode;
  className?: string;
}

export function DocxPreview({ filename, content, fallback, className }: DocxPreviewProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("loading");

  useEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    let cancelled = false;
    setPhase("loading");
    node.replaceChildren();
    void (async () => {
      try {
        const mod = await loadDocxPreview();
        const bytes = decodeDataUrl(content);
        if (cancelled) return;
        await mod.renderAsync(toArrayBuffer(bytes), node, node, {
          className: "docx",
          inWrapper: false,
          breakPages: true,
          ignoreLastRenderedPageBreak: false,
          experimental: true,
        });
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
    };
  }, [content]);

  if (phase === "error") return <>{fallback}</>;

  return (
    <div
      className={cx("file-preview", "file-preview--docx", styles.root, className)}
      data-office-kind="docx"
    >
      <div className={cx("file-preview__head", styles.head)}>
        <span className={cx("file-preview__name", styles.name)}>{filename}</span>
        <span className={cx("file-preview__kind", styles.kind)}>DOCX</span>
      </div>
      <div className={cx("file-preview__docx-scroll", styles.scroll)}>
        {phase === "loading" ? (
          <div className={styles.loading} role="status" aria-busy="true">
            <Skeleton count={6} height={22} />
          </div>
        ) : null}
        <div
          ref={bodyRef}
          className={styles.docxBody}
          data-testid="office-preview-body"
        />
      </div>
    </div>
  );
}
