/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import type { AuditFilters, AuditOutcome, AuditSource } from "../controller/types.js";
import {
  AUDIT_OUTCOMES,
  AUDIT_SOURCES,
  OUTCOME_LABEL,
  SOURCE_LABEL,
  isFiltersEmpty,
  toggleOutcome,
  toggleSource,
} from "../controller/types.js";

export interface AuditFiltersBarProps {
  filters: AuditFilters;
  onChange: (next: AuditFilters) => void;
}

export function AuditFiltersBar(props: AuditFiltersBarProps) {
  const { filters, onChange } = props;

  return (
    <section className="audit-filters-bar" data-testid="audit-filters-bar" aria-label={localize("audit.filters.ariaLabel", "Audit Log Filters")}>
      <div className="audit-filters-bar__row">
        <fieldset className="audit-filters-bar__group" aria-label={localize("audit.common.source", "Source")}>
          <legend>{localize("audit.common.source", "Source")}</legend>
          {AUDIT_SOURCES.map((s: AuditSource) => {
            const active = filters.sources.includes(s);
            return (
              <button
                key={s}
                type="button"
                role="switch"
                aria-checked={active}
                className={"audit-filters-bar__chip" + (active ? " is-active" : "")}
                onClick={() => onChange(toggleSource(filters, s))}
                data-testid={`audit-filter-source-${s}`}
              >
                {SOURCE_LABEL[s]}
              </button>
            );
          })}
        </fieldset>

        <fieldset className="audit-filters-bar__group" aria-label={localize("audit.common.outcome", "Outcome")}>
          <legend>{localize("audit.common.outcome", "Outcome")}</legend>
          {AUDIT_OUTCOMES.map((o: AuditOutcome) => {
            const active = filters.outcomes.includes(o);
            return (
              <button
                key={o}
                type="button"
                role="switch"
                aria-checked={active}
                className={"audit-filters-bar__chip audit-filters-bar__chip--" + o + (active ? " is-active" : "")}
                onClick={() => onChange(toggleOutcome(filters, o))}
                data-testid={`audit-filter-outcome-${o}`}
              >
                {OUTCOME_LABEL[o]}
              </button>
            );
          })}
        </fieldset>
      </div>

      <div className="audit-filters-bar__row">
        <label className="audit-filters-bar__field">
          <span>{localize("audit.filters.eventName", "Event Name")}</span>
          <input
            type="search"
            placeholder={localize("audit.filters.eventPlaceholder", "e.g. settings.open")}
            value={filters.eventQuery}
            onChange={(e) => onChange({ ...filters, eventQuery: e.target.value })}
            data-testid="audit-filter-event-query"
          />
        </label>
        <label className="audit-filters-bar__field">
          <span>{localize("audit.common.subject", "Subject")}</span>
          <input
            type="search"
            placeholder={localize("audit.filters.subjectPlaceholder", "subject substring match")}
            value={filters.subjectQuery}
            onChange={(e) => onChange({ ...filters, subjectQuery: e.target.value })}
            data-testid="audit-filter-subject-query"
          />
        </label>
        <label className="audit-filters-bar__field">
          <span>{localize("audit.filters.from", "From")}</span>
          <input
            type="datetime-local"
            value={filters.fromIso ?? ""}
            onChange={(e) => onChange({ ...filters, fromIso: e.target.value || undefined })}
            data-testid="audit-filter-from"
          />
        </label>
        <label className="audit-filters-bar__field">
          <span>{localize("audit.filters.to", "To")}</span>
          <input
            type="datetime-local"
            value={filters.toIso ?? ""}
            onChange={(e) => onChange({ ...filters, toIso: e.target.value || undefined })}
            data-testid="audit-filter-to"
          />
        </label>
        <button
          type="button"
          onClick={() => onChange({
            sources: [],
            outcomes: [],
            eventQuery: "",
            subjectQuery: "",
            fromIso: undefined,
            toIso: undefined,
          })}
          disabled={isFiltersEmpty(filters)}
          data-testid="audit-filter-clear"
        >
          {localize("audit.filters.clear", "Clear Filters")}
        </button>
      </div>
    </section>
  );
}

void AUDIT_OUTCOMES;
void AUDIT_SOURCES;
