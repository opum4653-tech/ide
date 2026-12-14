/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Crosshair, Play, Send } from "lucide-react";
import { Spinner, Tooltip } from "@app/ui-primitives";
import type { BrowserProjectReviewAudit } from "../../controller/browserController";

interface BrowserReviewPanelProps {
  audit: BrowserProjectReviewAudit | null;
  running: boolean;
  onRunAudit: () => void;
  onHighlightSelector: (selector: string) => void;
  onSendAuditToAi: (audit: BrowserProjectReviewAudit) => void;
}

export function BrowserReviewPanel({
  audit,
  running,
  onRunAudit,
  onHighlightSelector,
  onSendAuditToAi,
}: BrowserReviewPanelProps) {
  return (
    <div className="browser-dev-panel">
      <div className="browser-dev-panel__toolbar">
        <Tooltip content={running ? "Running audit..." : "Run project review audit"} side="top">
          <button
            type="button"
            className="browser-icon-btn browser-icon-btn--active"
            aria-label="Run project audit"
            disabled={running}
            onClick={onRunAudit}
          >
            {running ? <Spinner size={13} label="Running audit" /> : <Play size={13} />}
          </button>
        </Tooltip>

        {audit && (
          <>
            <span className="browser-audit-score">Score: {audit.summary.score}/100</span>
            <Tooltip content="Send audit findings to AI chat" side="top">
              <button
                type="button"
                className="browser-icon-btn"
                aria-label="Send review to AI"
                onClick={() => onSendAuditToAi(audit)}
              >
                <Send size={13} />
              </button>
            </Tooltip>
          </>
        )}
      </div>

      {!audit ? (
        <div className="browser-preview__console-empty">
          Click Run to check JS errors, HTTP failures, responsive overflow, broken images, vitals, accessibility, and SEO.
        </div>
      ) : (
        <div className="browser-dev-panel__scroll">
          <div className="browser-audit-chips">
            <span>Errors: {audit.summary.errorCount}</span>
            <span>HTTP Fail: {audit.summary.failedRequestsCount}</span>
            <span>Layout: {audit.summary.layoutIssueCount}</span>
            <span>Broken Imgs: {audit.summary.brokenAssetCount}</span>
            <span>A11y: {audit.summary.a11yIssueCount}</span>
            <span>SEO: {audit.summary.seoIssueCount}</span>
            {typeof audit.performance.lcpMs === "number" && <span>LCP: {audit.performance.lcpMs}ms</span>}
            {typeof audit.performance.cls === "number" && <span>CLS: {audit.performance.cls}</span>}
          </div>

          {audit.issues.length === 0 ? (
            <div className="browser-preview__console-empty">No runtime, layout, accessibility, or SEO issues detected on this page.</div>
          ) : (
            audit.issues.map((issue, idx) => (
              <div
                key={`${issue.category}-${idx}`}
                className={`browser-audit-issue browser-audit-issue--${issue.severity}`}
              >
                <div className="browser-audit-issue__main">
                  <strong>[{issue.category.toUpperCase()}] {issue.title}</strong>
                  <span>{issue.detail}</span>
                </div>
                {issue.selector && (
                  <Tooltip content={`Highlight ${issue.selector}`} side="top">
                    <button
                      type="button"
                      className="browser-icon-btn"
                      aria-label={`Highlight ${issue.selector}`}
                      onClick={() => onHighlightSelector(issue.selector!)}
                    >
                      <Crosshair size={12} />
                    </button>
                  </Tooltip>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
