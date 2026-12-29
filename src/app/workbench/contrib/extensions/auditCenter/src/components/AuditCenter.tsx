/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, useState } from "react";
import { localize } from "@app/nls";

import { AuditFiltersBar } from "./AuditFiltersBar.js";
import { SkeletonShapeBlock, WorkbenchWatermark } from "@app/primitives";
import { AuditStats } from "./AuditStats.js";
import {
  EMPTY_FILTERS,
  filterAuditEvents,
  formatAuditAt,
  formatAuditDetail,
  isFiltersEmpty,
  summarizeAuditEvents,
  type AuditEvent,
  type AuditFilters,
} from "../controller/types.js";

export interface AuditCenterProps {
  events: ReadonlyArray<AuditEvent>;
  loading?: boolean;
  error?: string | null;
  onLoad?: () => void | Promise<void>;
  onExport?: (format: "jsonl" | "json") => void | Promise<void>;
  onClear?: () => void | Promise<void>;
   
  pageSize?: number;
}

export function AuditCenter(props: AuditCenterProps) {
  const { events, loading = false, error = null, onLoad, onExport, onClear, pageSize = 50 } = props;

  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [page, setPage] = useState(0);
  const [pendingExport, setPendingExport] = useState<"jsonl" | "json" | null>(null);

  const filtered = useMemo(() => filterAuditEvents(events, filters), [events, filters]);
  const summary = useMemo(() => summarizeAuditEvents(filtered), [filtered]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageEvents = useMemo(
    () => filtered.slice(page * pageSize, (page + 1) * pageSize),
    [filtered, page, pageSize],
  );

  const filterKey = JSON.stringify(filters) + ":" + events.length;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useMemo(() => { setPage(0); }, [filterKey]);

  const handleExport = async (format: "jsonl" | "json") => {
    if (!onExport) return;
    setPendingExport(format);
    try {
      await onExport(format);
    } finally {
      setPendingExport(null);
    }
  };

  return (
    <div className="audit-center" data-testid="audit-center">
      <header className="audit-center__header">
        <h2>{localize("audit.center.title", "Authorization Audit Log")}</h2>
        <p className="audit-center__subtitle">
          {localize("audit.center.subtitle", "Local-first · Never uploaded · All audit events from Renderer, Main, Plugins, and Casdoor.")}
        </p>
        <div className="audit-center__actions">
          <button
            type="button"
            onClick={() => void onLoad?.()}
            disabled={loading}
            data-testid="audit-action-refresh"
          >
            {loading ? localize("audit.center.loading", "Loading…") : localize("audit.center.refresh", "Refresh")}
          </button>
          <button
            type="button"
            onClick={() => void handleExport("jsonl")}
            disabled={loading || pendingExport !== null || !onExport}
            data-testid="audit-action-export-jsonl"
          >
            {pendingExport === "jsonl" ? localize("audit.center.exporting", "Exporting…") : localize("audit.center.exportJsonl", "Export JSONL")}
          </button>
          <button
            type="button"
            onClick={() => void handleExport("json")}
            disabled={loading || pendingExport !== null || !onExport}
            data-testid="audit-action-export-json"
          >
            {pendingExport === "json" ? localize("audit.center.exporting", "Exporting…") : localize("audit.center.exportJson", "Export JSON")}
          </button>
          <button
            type="button"
            onClick={() => void onClear?.()}
            disabled={loading || !onClear}
            data-testid="audit-action-clear"
          >
            {localize("audit.center.clearLogs", "Clear Logs")}
          </button>
        </div>
      </header>

      <AuditStats summary={summary} />

      <AuditFiltersBar filters={filters} onChange={setFilters} />

      {error && (
        <p className="audit-center__error" role="alert" data-testid="audit-error">
          {error}
        </p>
      )}

      {loading ? (
        <div className="audit-center__loading" data-testid="audit-loading" role="status" aria-busy="true">
          <SkeletonShapeBlock shape="table-row" count={5} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="audit-center__empty" data-testid="audit-empty">
          <WorkbenchWatermark
            surface="panel"
            compact
            subtitle={
              isFiltersEmpty(filters)
                ? localize("audit.center.emptyNoRecords", "No audit records")
                : localize("audit.center.emptyNoMatch", "No records match the current filters")
            }
          />
        </div>
      ) : (
        <>
          <table className="audit-center__table" data-testid="audit-table">
            <thead>
              <tr>
                <th>{localize("audit.center.colTime", "Time")}</th>
                <th>{localize("audit.common.source", "Source")}</th>
                <th>{localize("audit.center.colEvent", "Event")}</th>
                <th>{localize("audit.common.outcome", "Outcome")}</th>
                <th>{localize("audit.common.subject", "Subject")}</th>
                <th>{localize("audit.center.colDetails", "Details")}</th>
              </tr>
            </thead>
            <tbody>
              {pageEvents.map((e) => (
                <tr key={e.id} data-testid={`audit-row-${e.id}`}>
                  <td>{formatAuditAt(e.at)}</td>
                  <td>
                    <span className={"audit-center__source audit-center__source--" + e.source}>
                      {e.source}
                    </span>
                  </td>
                  <td><code>{e.event}</code></td>
                  <td>
                    <span className={"audit-center__outcome audit-center__outcome--" + e.outcome}>
                      {e.outcome}
                    </span>
                  </td>
                  <td>{e.subject ?? "—"}</td>
                  <td className="audit-center__detail" title={formatAuditDetail(e.detail)}>
                    {formatAuditDetail(e.detail)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <nav className="audit-center__pagination" aria-label={localize("audit.center.pagination", "Pagination")}>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              data-testid="audit-page-prev"
            >
              {localize("audit.center.prevPage", "Previous")}
            </button>
            <span data-testid="audit-page-info">
              {localize("audit.center.pageInfo", "Page {0} / {1} · {2} items total", page + 1, totalPages, filtered.length)}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              data-testid="audit-page-next"
            >
              {localize("audit.center.nextPage", "Next")}
            </button>
          </nav>
        </>
      )}
    </div>
  );
}

void EMPTY_FILTERS;
void filterAuditEvents;
void summarizeAuditEvents;
