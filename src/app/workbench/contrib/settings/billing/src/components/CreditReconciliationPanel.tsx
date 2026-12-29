/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { localize } from "@app/nls";
import { RefreshButton, SkeletonShapeBlock } from "@app/primitives";
import { BarChart3 } from "lucide-react";
import { casdoorExportCreditReconciliation, casdoorGetCreditReconciliation, casdoorStatus } from "@/lib/casdoor/casdoorClient";
import { invoke } from "@app/platform/electronApi";
import { exportTextFile } from "@app/contract/ninsorAgentClient";
import type { CasdoorReconciliationBucket, CasdoorReconciliationReport } from "@app/authCasdoor";

function SectionShell({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return <div className="settings-section"><h2 className="settings-section__title">{title}</h2>{desc && <p className="settings-section__desc">{desc}</p>}<div className="settings-section__body">{children}</div></div>;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message.replace(/^Error:\s*/, "");
  return String(error || localize("billing.common.operationFailed", "Operation failed")).replace(/^Error:\s*/, "");
}

function number(value: number): string { return new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(value); }
function amountMinor(value: number): string { return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 100); }
function amountMajor(value: number): string { return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(value); }
function amounts(values: Record<string, number> | undefined): string {
  if (!values || Object.keys(values).length === 0) return localize("billing.common.none", "None");
  return Object.entries(values).map(([currency, value]) => `${currency} ${amountMinor(value)}`).join(" · ");
}
function majorAmounts(values: Record<string, number> | undefined): string {
  if (!values || Object.keys(values).length === 0) return localize("billing.common.none", "None");
  return Object.entries(values).map(([currency, value]) => `${currency} ${amountMajor(value)}`).join(" · ");
}
function bucketLabel(bucket: CasdoorReconciliationBucket): string {
  return localize(
    "billing.recon.bucketLabel",
    "{0} reqs · {1} tokens · {2} credits · Upstream cost {3}",
    number(bucket.requests),
    number(bucket.totalTokens),
    number(bucket.pointsSettled),
    number(bucket.upstreamCost),
  );
}

function externalBucketLabel(bucket: CasdoorReconciliationBucket): string {
  return localize(
    "billing.recon.externalBucketLabel",
    "{0} reqs · {1} tokens · External cost {2}",
    number(bucket.requests),
    number(bucket.totalTokens),
    number(bucket.externalCost ?? 0),
  );
}

function dimensionList(values: Record<string, CasdoorReconciliationBucket> | undefined, empty = localize("billing.recon.emptyRecords", "No records")) {
  const entries = Object.entries(values ?? {});
  if (entries.length === 0) return <li className="shortcuts-list__row"><span className="settings-hint">{empty}</span></li>;
  return entries.map(([key, bucket]) => <li key={key} className="shortcuts-list__row"><span className="shortcuts-list__action">{key}</span><span className="shortcuts-list__key">{bucketLabel(bucket)}</span></li>);
}

function externalDimensionList(values: Record<string, CasdoorReconciliationBucket> | undefined, empty = localize("billing.recon.emptyExternalRecords", "No external cost records")) {
  const entries = Object.entries(values ?? {});
  if (entries.length === 0) return <li className="shortcuts-list__row"><span className="settings-hint">{empty}</span></li>;
  return entries.map(([key, bucket]) => <li key={key} className="shortcuts-list__row"><span className="shortcuts-list__action">{key}</span><span className="shortcuts-list__key">{externalBucketLabel(bucket)}</span></li>);
}

export function CreditReconciliationPanel() {
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [report, setReport] = useState<CasdoorReconciliationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [walletId, setWalletId] = useState("");
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  const reload = useCallback(async (requestedWalletId = "") => {
    setLoading(true);
    setMessage(null);
    try {
      const status = await casdoorStatus().catch(() => null);
      setTenantId(status?.tenantContext.activeTenantId ?? null);
      const next = requestedWalletId.trim()
        ? await casdoorGetCreditReconciliation(undefined, undefined, requestedWalletId.trim())
        : await casdoorGetCreditReconciliation();
      setReport(next);
    } catch (error) {
      setReport(null);
      setMessage({ kind: "err", text: localize("billing.recon.loadFailed", "Failed to load reconciliation report: {0}", describeError(error)) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const exportReport = useCallback(async () => {
    setExporting(true);
    setMessage(null);
    try {
      const exported = await casdoorExportCreditReconciliation(undefined, undefined, walletId.trim() || undefined);
      const selectedPath = await invoke<string | null>("dialog:save", { defaultPath: exported.filename, filters: [{ name: "CSV", extensions: ["csv"] }] });
      if (!selectedPath) return;
      await exportTextFile(selectedPath, exported.body);
      const suffix = exported.reportId
        ? ` (${localize("billing.recon.reportLabel", "Report")} ${exported.reportId})`
        : exported.reportHash
          ? ` (${localize("billing.recon.reportHashShort", "Report hash")} ${exported.reportHash.slice(0, 12)}…)`
          : "";
      setMessage({ kind: "ok", text: localize("billing.recon.exported", "Reconciliation CSV exported: {0}{1}", selectedPath, suffix) });
    } catch (error) {
      setMessage({ kind: "err", text: localize("billing.recon.exportFailed", "Failed to export reconciliation report: {0}", describeError(error)) });
    } finally {
      setExporting(false);
    }
  }, [walletId]);

  return (
    <SectionShell title={localize("billing.recon.title", "Cost Reconciliation")} desc={localize("billing.recon.desc", "Summarize the local tenant credit ledger alongside imported New API external costs. External costs must be imported by an independent Worker; direct provider costs, quota-derived estimates, and configured-rate estimates are shown separately.")}>
      {!tenantId ? <p className="settings-hint">{localize("billing.recon.signInRequired", "Sign in and select a tenant first to view cost reconciliation.")}</p> : <p className="settings-hint">{localize("billing.common.currentTenant", "Current tenant")}: <strong>{tenantId}</strong> · {localize("billing.recon.requiresCreditsRead", "Requires credits read permission")}</p>}
      <div className="settings-actions">
        <label className="settings-field"><span className="settings-field__label">{localize("billing.recon.walletScope", "Shared Wallet Scope (Optional)")}</span><input className="settings-input" value={walletId} onChange={(event) => setWalletId(event.target.value)} placeholder={localize("billing.recon.walletPlaceholder", "Enter walletId, blank for tenant")} /></label>
        <RefreshButton variant="unstyled" className="settings-btn" iconSize={14} onRefresh={() => reload(walletId)} loading={loading} disabled={loading || exporting}>{" "}{loading ? localize("billing.common.loading", "Loading…") : localize("billing.common.refresh", "Refresh")}</RefreshButton>
        <button className="settings-btn" onClick={() => void exportReport()} disabled={loading || exporting || !tenantId}><BarChart3 size={14} /> {exporting ? localize("billing.recon.exporting", "Exporting…") : localize("billing.recon.exportCsv", "Export CSV")}</button>
      </div>
      {loading && !report && (
        <div role="status" aria-busy="true">
          <SkeletonShapeBlock shape="table-row" count={6} />
        </div>
      )}
      {report && <>
        <p className="settings-hint" data-testid="credit-reconciliation-scope">{localize("billing.recon.scopeLabel", "Scope")}: {report.scope === "wallet" ? localize("billing.panel.sharedWallet", "Shared Wallet {0}", report.walletId) : localize("billing.recon.currentTenant", "Current tenant")}</p>
        <div className="account-section" data-testid="credit-reconciliation-summary">
          <div className="account-section__header"><h3 className="account-section__title"><BarChart3 size={16} /> {localize("billing.recon.overview", "Overview")}</h3><span className="account-badge account-badge--ok">{localize("billing.recon.localLedger", "Local Ledger")}</span></div>
          <ul className="shortcuts-list">
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.reqTokens", "Requests / Tokens")}</span><span className="shortcuts-list__key">{number(report.total.requests)} {localize("billing.recon.reqsUnit", "reqs")} · {number(report.total.totalTokens)} tokens</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.settledCredits", "Settled Credits")}</span><span className="shortcuts-list__key">{number(report.total.pointsSettled)}</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.upstreamCost", "Upstream Cost")}</span><span className="shortcuts-list__key">{number(report.total.upstreamCost)} ({localize("billing.recon.entriesWithCost", "{0} with cost", number(report.total.upstreamCostEntries))})</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.externalCost", "External Cost")}</span><span className="shortcuts-list__key">{report.external?.totalCostByCurrency && Object.keys(report.external.totalCostByCurrency).length > 1 ? Object.entries(report.external.totalCostByCurrency).map(([currency, cost]) => `${currency} ${number(cost)}`).join(" · ") : number(report.external?.totalCost ?? 0)} ({number(report.external?.records ?? 0)} {localize("billing.recon.recordsUnit", "records")}, {report.external?.providerReportedRecords ? localize("billing.recon.providerReported", "Provider reported") : report.external?.providerReportedQuotaRecords ? localize("billing.recon.quotaDerived", "Quota derived") : report.external?.records ? localize("billing.recon.configDerived", "Config derived / unverified") : localize("billing.recon.notImported", "Not imported")})</span></li>
            {report.external?.costBasis && Object.entries(report.external.costBasis).map(([basis, cost]) => <li key={basis} className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.costBasis", "Cost Basis")}: {basis}</span><span className="shortcuts-list__key">{number(cost)}</span></li>)}
            {report.external && <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.reconcileMatch", "Reconciliation Match")}</span><span className="shortcuts-list__key">{number(report.external.matchedRecords)} {localize("billing.recon.matched", "matched")} · {number(report.external.unmatchedRecords)} {localize("billing.recon.unmatched", "unmatched")}</span></li>}
            <li className="shortcuts-list__row" data-testid="credit-reconciliation-coverage"><span className="shortcuts-list__action">{localize("billing.recon.costCoverage", "Cost Coverage")}</span><span className="shortcuts-list__key">{number(report.coveragePercent)}%</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.reportId", "Report ID")}</span><span className="shortcuts-list__key">{report.reportId}</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.reportHash", "Report Hash")}</span><span className="shortcuts-list__key">{report.reportHash}</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.reportTime", "Generated At")}</span><span className="shortcuts-list__key">{new Date(report.generatedAt).toLocaleString()}</span></li>
          </ul>
        </div>
        {report.commerce && <div className="account-section" data-testid="credit-reconciliation-commerce">
          <div className="account-section__header"><h3 className="account-section__title">{localize("billing.recon.commerceSummary", "Commercial Orders Summary")}</h3><span className="account-badge account-badge--ok">{localize("billing.recon.nativeCurrency", "Native Currency")}</span></div>
          <ul className="shortcuts-list">
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.netRevenue", "Net Revenue")}</span><span className="shortcuts-list__key">{amounts(report.commerce.netAmountMinorByCurrency)}</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.grossVsRefundedOrders", "Gross / Refunded Orders")}</span><span className="shortcuts-list__key">{number(report.commerce.grossOrders)} / {number(report.commerce.refundedOrders)}</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.grossRevenue", "Gross Revenue")}</span><span className="shortcuts-list__key">{amounts(report.commerce.grossAmountMinorByCurrency)}</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.refundedAmount", "Refunded Amount")}</span><span className="shortcuts-list__key">{amounts(report.commerce.refundedAmountMinorByCurrency)}</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.netCredits", "Net Credits")}</span><span className="shortcuts-list__key">{number(report.commerce.netPoints)}</span></li>
          </ul>
          <p className="settings-hint">{localize("billing.recon.commerceDisclaimer", "Amounts are displayed in original order currency without FX conversion; this summary is not a general ledger.")}</p>
        </div>}
        {report.economics && <div className="account-section" data-testid="credit-reconciliation-economics">
          <div className="account-section__header"><h3 className="account-section__title">{localize("billing.recon.unitEconomics", "Unit Economics")}</h3><span className="account-badge account-badge--ok">{localize("billing.recon.tieredEvidence", "Tiered Evidence")}</span></div>
          <ul className="shortcuts-list">
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.settledCredits", "Settled Credits")}</span><span className="shortcuts-list__key">{number(report.economics.settledPoints)}</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.verifiedCost", "Verified Cost")}</span><span className="shortcuts-list__key">{amounts(report.economics.verifiedExternalCostByCurrency)} ({number(report.economics.verifiedCostRecords)} {localize("billing.recon.recordsUnit", "records")})</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.costMatchRate", "Cost Match Rate")}</span><span className="shortcuts-list__key">{number(report.economics.costCoveragePercent)}% ({number(report.economics.matchedVerifiedCostRecords)} / {number(report.economics.verifiedCostRecords)})</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.unmatchedVerifiedCost", "Unmatched Verified Cost")}</span><span className="shortcuts-list__key">{amounts(report.economics.unmatchedVerifiedExternalCostByCurrency)} ({number(report.economics.unmatchedVerifiedCostRecords)} {localize("billing.recon.recordsUnit", "records")})</span></li>
            <li className="shortcuts-list__row"><span className="shortcuts-list__action">{localize("billing.recon.sameCurrencyMargin", "Same-Currency Contribution Margin")}</span><span className="shortcuts-list__key">{majorAmounts(report.economics.contributionMarginMajorByCurrency)}</span></li>
          </ul>
          <p className="settings-hint">{localize("billing.recon.economicsDisclaimer", "Contribution margin is only computed when order revenue and verified cost share the same currency with verified evidence; no cross-currency conversion is performed and New API quota is never treated as currency.")}</p>
        </div>}
        <div className="account-section" data-testid="credit-reconciliation-models"><div className="account-section__header"><h3 className="account-section__title">{localize("billing.recon.byModel", "By Model")}</h3></div><ul className="shortcuts-list">{dimensionList(report.byModel)}</ul></div>
        <div className="account-section" data-testid="credit-reconciliation-subjects"><div className="account-section__header"><h3 className="account-section__title">{localize("billing.recon.bySubject", "By Member")}</h3></div><ul className="shortcuts-list">{dimensionList(report.bySubject)}</ul></div>
        <div className="account-section" data-testid="credit-reconciliation-actors"><div className="account-section__header"><h3 className="account-section__title">{localize("billing.recon.byActor", "By Initiating Member")}</h3></div><p className="settings-hint">{localize("billing.recon.actorHint", "Shared wallet requests are attributed to the initiating Casdoor member; personal accounts have no separate actor dimension.")}</p><ul className="shortcuts-list">{dimensionList(report.byActor, localize("billing.recon.emptyActorRecords", "No shared wallet initiating member records"))}</ul></div>
        {report.external && <div className="account-section" data-testid="credit-reconciliation-external-actors"><div className="account-section__header"><h3 className="account-section__title">{localize("billing.recon.externalByActor", "New API External Cost · By Initiating Member")}</h3></div><ul className="shortcuts-list">{externalDimensionList(report.external.byActor)}</ul></div>}
        <div className="account-section" data-testid="credit-reconciliation-agents"><div className="account-section__header"><h3 className="account-section__title">{localize("billing.recon.byAgent", "By Agent / Workflow")}</h3></div><ul className="shortcuts-list">{dimensionList(report.byAgent, localize("billing.recon.noAgentTag", "Requests did not carry an agent identifier"))}</ul></div>
        <div className="account-section" data-testid="credit-reconciliation-sessions"><div className="account-section__header"><h3 className="account-section__title">{localize("billing.recon.bySession", "By Session")}</h3></div><ul className="shortcuts-list">{dimensionList(report.bySession, localize("billing.recon.noSessionTag", "Requests did not carry a session identifier"))}</ul></div>
      </>}
      {message && <p className={`settings-msg ${message.kind === "ok" ? "settings-msg--ok" : message.kind === "warn" ? "settings-msg--warn" : "settings-msg--err"}`} data-testid="credit-reconciliation-message" role="alert">{message.text}</p>}
    </SectionShell>
  );
}

export default CreditReconciliationPanel;
