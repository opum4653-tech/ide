/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { localize } from "@app/nls";
import { Skeleton } from "@app/ui-primitives";
import { cx } from "../../controller/cx";
import { decodeDataUrl } from "../../controller/officePreview";
import { loadXlsx } from "../../controller/officePreviewLoader";
import styles from "../../styles/OfficePreview.module.css";

const MAX_INITIAL_SHEETS = 5;
const MAX_PREVIEW_ROWS = 500;
const MAX_PREVIEW_COLS = 64;

type Phase = "loading" | "ready" | "error";

interface RenderedSheet {
  name: string;
  rows: string[][];
  truncated: boolean;
}

export interface XlsxPreviewProps {
  filename: string;
  content: string;
  fallback: ReactNode;
  className?: string;
}

export function XlsxPreview({ filename, content, fallback, className }: XlsxPreviewProps) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [sheets, setSheets] = useState<RenderedSheet[]>([]);
  const [visibleCount, setVisibleCount] = useState(MAX_INITIAL_SHEETS);

  useEffect(() => {
    let cancelled = false;
    setPhase("loading");
    setSheets([]);
    setVisibleCount(MAX_INITIAL_SHEETS);
    void (async () => {
      try {
        const mod = await loadXlsx();
        const bytes = decodeDataUrl(content);
        if (cancelled) return;
        const workbook = mod.read(bytes, { type: "array", cellDates: true });
        const rendered: RenderedSheet[] = (workbook.SheetNames ?? []).map((name) => {
          const sheet = workbook.Sheets[name];
          const rawRows = mod.utils.sheet_to_json<unknown[]>(sheet, {
            header: 1,
            raw: false,
            defval: "",
          });
          const truncated = rawRows.length > MAX_PREVIEW_ROWS;
          const rows = rawRows.slice(0, MAX_PREVIEW_ROWS).map((row) =>
            Array.isArray(row)
              ? row.slice(0, MAX_PREVIEW_COLS).map((cell) => (cell == null ? "" : String(cell)))
              : [],
          );
          return { name, rows, truncated };
        });
        if (cancelled) return;
        setSheets(rendered);
        setPhase("ready");
      } catch {
        if (cancelled) return;
        setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [content]);

  const visibleSheets = useMemo(
    () => sheets.slice(0, visibleCount),
    [sheets, visibleCount],
  );

  if (phase === "error") return <>{fallback}</>;

  return (
    <div
      className={cx("file-preview", "file-preview--sheet", styles.root, className)}
      data-office-kind="xlsx"
    >
      <div className={cx("file-preview__head", styles.head)}>
        <span className={cx("file-preview__name", styles.name)}>{filename}</span>
        <span className={cx("file-preview__kind", styles.kind)}>XLSX</span>
        {phase === "ready" ? (
          <span className={styles.meta}>{localize("workbench.xlsxPreview.sheetCount", "{0} sheets", sheets.length)}</span>
        ) : null}
      </div>
      <div className={cx("file-preview__sheet-scroll", styles.scroll)}>
        {phase === "loading" ? (
          <div className={styles.loading} role="status" aria-busy="true">
            <Skeleton count={5} height={24} />
          </div>
        ) : null}
        {phase === "ready" && sheets.length === 0 ? (
          <div className={styles.loading} role="status">
            {localize("workbench.xlsxPreview.noSheets", "No worksheets in workbook.")}
          </div>
        ) : null}
        <div data-testid="office-preview-body">
          {visibleSheets.map((sheet) => (
            <section key={sheet.name} className={styles.sheet}>
              <h4 className={styles.sheetName}>{sheet.name}</h4>
              <div className={styles.sheetBody}>
                <table>
                  <tbody>
                    {sheet.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {sheet.truncated ? (
                  <div className={styles.meta}>
                    {localize("workbench.xlsxPreview.truncated", "Showing first {0} rows.", MAX_PREVIEW_ROWS)}
                  </div>
                ) : null}
              </div>
            </section>
          ))}
        </div>
        {phase === "ready" && visibleCount < sheets.length ? (
          <button
            type="button"
            className={styles.more}
            onClick={() => setVisibleCount((count) => count + MAX_INITIAL_SHEETS)}
          >
            {localize("workbench.xlsxPreview.showMoreSheets", "Show more sheets ({0})", sheets.length - visibleCount)}
          </button>
        ) : null}
      </div>
    </div>
  );
}
