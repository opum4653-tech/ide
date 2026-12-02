/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AuditSummary } from "./types.js";
import { AUDIT_OUTCOMES, AUDIT_SOURCES, OUTCOME_LABEL, SOURCE_LABEL } from "./types.js";

export interface AuditStatsProps {
  summary: AuditSummary;
}

export function AuditStats(props: AuditStatsProps) {
  const { summary } = props;
  return (
    <section className="audit-stats" data-testid="audit-stats" aria-label="审计日志统计">
      <div className="audit-stats__total" data-testid="audit-stats-total">
        共 <strong>{summary.total}</strong> 条
      </div>
      <div className="audit-stats__groups">
        <div className="audit-stats__group" aria-label="按来源">
          {AUDIT_SOURCES.map((s) => (
            <span
              key={s}
              className={"audit-stats__chip audit-stats__chip--source-" + s}
              data-testid={`audit-stats-source-${s}`}
            >
              {SOURCE_LABEL[s]}: <strong>{summary.bySource[s] ?? 0}</strong>
            </span>
          ))}
        </div>
        <div className="audit-stats__group" aria-label="按结果">
          {AUDIT_OUTCOMES.map((o) => (
            <span
              key={o}
              className={"audit-stats__chip audit-stats__chip--outcome-" + o}
              data-testid={`audit-stats-outcome-${o}`}
            >
              {OUTCOME_LABEL[o]}: <strong>{summary.byOutcome[o] ?? 0}</strong>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
