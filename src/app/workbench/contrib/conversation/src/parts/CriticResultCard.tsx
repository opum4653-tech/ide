/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import type { CriticGateVerdict } from "@app/platform-agent/common";

export interface CriticResultCardProps {
  verdict: CriticGateVerdict;
}

function CriticResultCardInner({ verdict }: CriticResultCardProps) {
  const [expanded, setExpanded] = useState(false);
  const tone = verdict.passed ? "pass" : verdict.score >= 0.5 ? "retry" : "fail";
  const label = verdict.passed
    ? "Verification Passed"
    : verdict.score >= 0.5
      ? "Verification Needs Revision"
      : "Verification Failed";

  const hasDetails = Boolean(verdict.reason || verdict.missingChecks.length > 0);
  const scorePct = Math.round(Math.max(0, Math.min(1, verdict.score)) * 100);

  return (
    <div
      className={`critic-result-card critic-result-card--${tone}`}
      data-testid="critic-result-card"
    >
      <div className="critic-result-card__head">
        <span className="critic-result-card__icon" aria-hidden="true">
          {tone === "pass" ? (
            <CheckCircle2 size={14} strokeWidth={2} />
          ) : tone === "retry" ? (
            <RefreshCw size={14} strokeWidth={2} />
          ) : (
            <AlertCircle size={14} strokeWidth={2} />
          )}
        </span>
        <span className="critic-result-card__label">{label}</span>
        <span className="critic-result-card__meta">{scorePct}% score</span>
        {hasDetails && (
          <button
            type="button"
            className="critic-result-card__toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            data-testid="critic-result-toggle"
          >
            {expanded ? <ChevronDown size={13} strokeWidth={1.75} /> : <ChevronRight size={13} strokeWidth={1.75} />}
            <span>{expanded ? "Hide details" : "Details"}</span>
          </button>
        )}
      </div>
      {expanded && hasDetails && (
        <div className="critic-result-card__body" data-testid="critic-result-body">
          {verdict.reason && <p className="critic-result-card__summary">{verdict.reason}</p>}
          {verdict.missingChecks.length > 0 && (
            <ul className="critic-result-card__list">
              {verdict.missingChecks.map((check, idx) => (
                <li key={idx}>{check}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export const CriticResultCard = memo(CriticResultCardInner);
