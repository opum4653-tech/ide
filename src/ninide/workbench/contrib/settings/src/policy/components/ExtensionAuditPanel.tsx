/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useMemo } from "react";
import { localize } from "@ninide/nls";
import { useExtensionAuditPanel } from "@/hooks/useExtensionAuditPanel";
import type { ExtensionAuditDecision } from "@ninide/agent-rpc/extension-audit-event-parser";

export interface ExtensionAuditPanelProps {

  hookResult?: ReturnType<typeof useExtensionAuditPanel>;
   
  className?: string;
}

function actionLabel(action: ExtensionAuditDecision["action"]): string {
  switch (action) {
    case "allow":
      return localize("settings.extensionAudit.action.allow", "Allow");
    case "deny":
      return localize("settings.extensionAudit.action.deny", "Deny");
    case "needs-review":
      return localize("settings.extensionAudit.action.needsReview", "Needs Review");
    default:
      return action;
  }
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return localize("settings.extensionAudit.noReportsYet", "No policy reports received yet");
   
  return localize("settings.extensionAudit.lastResolved", "Last resolved {0}", iso);
}

function ExtensionAuditPanelInner({
  hookResult,
  className,
}: ExtensionAuditPanelProps) {
  const hook = useExtensionAuditPanel();
  const { reports, summary, clear } = hookResult ?? hook;
  const latestReport = useMemo(() => {
    if (reports.length === 0) return null;
     
    return reports[reports.length - 1];
  }, [reports]);
  const hasReports = latestReport !== null;

  return (
    <section
      className={`extension-audit-panel${className ? ` ${className}` : ""}`}
      data-testid="extension-audit-panel"
      data-report-count={reports.length}
      aria-live="polite"
      aria-atomic="false"
    >
      <header className="extension-audit-panel__header">
        <h3 className="extension-audit-panel__title">{localize("settings.extensionAudit.title", "Extension Policy Audit")}</h3>
        <span
          className="extension-audit-panel__timestamp"
          data-testid="extension-audit-timestamp"
        >
          {formatTimestamp(summary.latest)}
        </span>
      </header>

      {hasReports && latestReport ? (
        <>
          <dl className="extension-audit-panel__summary" data-testid="extension-audit-summary">
            <div className="extension-audit-panel__metric" data-tone="allow">
              <dt>{localize("settings.extensionAudit.metric.allowed", "Allowed")}</dt>
              <dd data-testid="extension-audit-allowed">{summary.totalAllowed}</dd>
            </div>
            <div className="extension-audit-panel__metric" data-tone="deny">
              <dt>{localize("settings.extensionAudit.metric.denied", "Denied")}</dt>
              <dd data-testid="extension-audit-denied">{summary.totalDenied}</dd>
            </div>
            <div className="extension-audit-panel__metric" data-tone="needs-review">
              <dt>{localize("settings.extensionAudit.metric.needsReview", "Needs Review")}</dt>
              <dd data-testid="extension-audit-needs-review">
                {summary.totalNeedsReview}
              </dd>
            </div>
            <div className="extension-audit-panel__metric" data-tone="resolves">
              <dt>{localize("settings.extensionAudit.metric.resolves", "Resolves")}</dt>
              <dd data-testid="extension-audit-resolves">{summary.reports}</dd>
            </div>
            <div className="extension-audit-panel__metric" data-tone="total">
              <dt>{localize("settings.extensionAudit.metric.decisions", "Decisions")}</dt>
              <dd data-testid="extension-audit-last-decision-count">
                {summary.lastDecisionCount}
              </dd>
            </div>
          </dl>

          {latestReport.decisions.length === 0 ? (

            <p
              className="extension-audit-panel__empty"
              data-testid="extension-audit-no-decisions"
            >
              {localize("settings.extensionAudit.noDecisions", "No Pi extensions configured in the current profile — policy is ready and admission decisions will appear here after extensions are installed (last resolved {0}).", latestReport.generatedAt)}
            </p>
          ) : (
          <ul
            className="extension-audit-panel__rows"
            data-testid="extension-audit-rows"
          >
            {latestReport.decisions.map((decision) => (
              <li
                key={`${decision.id}::${decision.packageName ?? ""}`}
                className="extension-audit-panel__row"
                data-testid="extension-audit-row"
                data-decision-id={decision.id}
                data-action={decision.action}
              >
                <span className="extension-audit-panel__row-id">{decision.id}</span>
                <span
                  className="extension-audit-panel__action"
                  data-testid={`extension-audit-action-${decision.action}`}
                >
                  {actionLabel(decision.action)}
                </span>
                <span className="extension-audit-panel__reason">{decision.reason}</span>
              </li>
            ))}
          </ul>
          )}

          <button
            type="button"
            className="extension-audit-panel__clear"
            data-testid="extension-audit-clear"
            onClick={() => clear()}
          >
            {localize("settings.extensionAudit.clear", "Clear History")}
          </button>
        </>
      ) : (
        <p
          className="extension-audit-panel__empty"
          data-testid="extension-audit-empty"
        >
          {localize("settings.extensionAudit.empty", "No extension policy reports received from the agent host yet ({0} received). Per-extension admission decisions will appear here after starting a session.", summary.reports)}
        </p>
      )}
    </section>
  );
}

export const ExtensionAuditPanel = memo(ExtensionAuditPanelInner);
