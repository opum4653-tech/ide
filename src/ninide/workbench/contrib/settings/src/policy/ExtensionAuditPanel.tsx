/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useMemo } from "react";
import { useExtensionAuditPanel } from "@/hooks/useExtensionAuditPanel";
import type { ExtensionAuditDecision } from "@ninide/agent-rpc/extension-audit-event-parser";

export interface ExtensionAuditPanelProps {

  hookResult?: ReturnType<typeof useExtensionAuditPanel>;
   
  className?: string;
}

const ACTION_LABELS: Record<ExtensionAuditDecision["action"], string> = {
  allow: "允许",
  deny: "拒绝",
  "needs-review": "待复核",
};

function actionLabel(action: ExtensionAuditDecision["action"]): string {
  return ACTION_LABELS[action] ?? action;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "尚未收到策略报告";
   
  return `最近一次解析 ${iso}`;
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
        <h3 className="extension-audit-panel__title">插件策略审计</h3>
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
              <dt>允许</dt>
              <dd data-testid="extension-audit-allowed">{summary.totalAllowed}</dd>
            </div>
            <div className="extension-audit-panel__metric" data-tone="deny">
              <dt>拒绝</dt>
              <dd data-testid="extension-audit-denied">{summary.totalDenied}</dd>
            </div>
            <div className="extension-audit-panel__metric" data-tone="needs-review">
              <dt>待复核</dt>
              <dd data-testid="extension-audit-needs-review">
                {summary.totalNeedsReview}
              </dd>
            </div>
            <div className="extension-audit-panel__metric" data-tone="resolves">
              <dt>解析次数</dt>
              <dd data-testid="extension-audit-resolves">{summary.reports}</dd>
            </div>
            <div className="extension-audit-panel__metric" data-tone="total">
              <dt>决策数</dt>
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
              {`当前 profile 里没有已配置的 Pi 扩展 —— 策略已就绪,安装扩展后这里会逐条显示准入决策(最近一次解析 ${latestReport.generatedAt})。`}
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
            清空记录
          </button>
        </>
      ) : (
        <p
          className="extension-audit-panel__empty"
          data-testid="extension-audit-empty"
        >
          {`尚未收到 agent host 的插件策略报告(已收到 ${summary.reports} 条)。启动一次会话后这里会显示逐个扩展的准入决策。`}
        </p>
      )}
    </section>
  );
}

export const ExtensionAuditPanel = memo(ExtensionAuditPanelInner);
