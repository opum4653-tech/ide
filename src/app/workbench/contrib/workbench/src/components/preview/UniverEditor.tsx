/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SkeletonShapeBlock } from "@app/primitives";
import { loadUniverDoc, loadUniverSheet, type UniverHandle } from "../../controller/univerLoader";

export function UniverEditor({
  filename,
  kind,
  data,
  fallback,
}: {
  filename: string;
   
  kind: "sheet" | "docx";
   
  data: unknown;
   
  fallback: ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let handle: UniverHandle | null = null;

    (async () => {
      try {
        const runtime = kind === "sheet" ? await loadUniverSheet() : await loadUniverDoc();
        const container = hostRef.current;
        if (cancelled || !container) return;
        handle = runtime.create(container, data);
        if (cancelled) {
          handle.univer.dispose();
          handle = null;
          return;
        }
        setReady(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      try {
        handle?.univer.dispose();
      } catch {
         
      }
    };
  }, [kind, data]);

  if (failed) return <>{fallback}</>;

  return (
    <div className="file-preview file-preview--univer">
      <div className="file-preview__head">
        <span className="file-preview__name">{filename}</span>
        <span className="file-preview__kind">
          {kind === "sheet" ? "Spreadsheet" : "Document"}
        </span>
        <span className="file-preview__univer-badge">Editable</span>
      </div>
      <div className="file-preview__univer-host" ref={hostRef}>
        {!ready && (
          <div className="file-preview__univer-loading">
            <SkeletonShapeBlock shape={kind === "sheet" ? "sheet-grid" : "preview-page"} count={kind === "sheet" ? 6 : 8} />
          </div>
        )}
      </div>
    </div>
  );
}
