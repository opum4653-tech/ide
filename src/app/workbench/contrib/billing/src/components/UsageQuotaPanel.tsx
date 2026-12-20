/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";
import { localize } from "@app/nls";
import { Select } from "@app/ui-primitives";
import {
  loadUsage,
  summarizeUsage,
  checkQuota,
  loadQuotaConfig,
  saveQuotaConfig,
  todayKey,
  monthKey,
  type UsageRecord,
  type QuotaConfig,
} from "@app/platform/billing/usage-quota";
import { casdoorGetCredits, casdoorGetSelectedCreditWalletCredits, casdoorGetSelectedCreditWalletId, casdoorStatus } from "@/lib/casdoor/casdoorClient";
import type { CasdoorCreditAccount } from "@app/auth-casdoor";

export function UsageQuotaPanel() {
  const [records, setRecords] = useState<UsageRecord[]>([]);
  const [config, setConfig] = useState<QuotaConfig | null>(null);
  const [period, setPeriod] = useState<"daily" | "monthly">("daily");
  const [account, setAccount] = useState<CasdoorCreditAccount | null>(null);
  const [accountScope, setAccountScope] = useState<string | null>(null);
  const authVersion = useLiveStatusStore((s) => s.authVersion);

  useEffect(() => {
    setRecords(loadUsage());
    setConfig(loadQuotaConfig());
    let disposed = false;
    void (async () => {
      try {
        const status = await casdoorStatus();
        if (status.status !== "signed_in" || !status.tenantContext.activeTenantId) return;
        const walletId = await casdoorGetSelectedCreditWalletId();
        const next = walletId ? await casdoorGetSelectedCreditWalletCredits() : await casdoorGetCredits();
        if (!disposed) {
          setAccount(next);
          setAccountScope(walletId ? localize("billing.panel.sharedWallet", "Shared Wallet {0}", walletId) : localize("billing.panel.personalAccount", "Personal Credits Account"));
        }
      } catch {
         
      }
    })();
    return () => { disposed = true; };
  }, [authVersion]);

  const key = period === "daily" ? todayKey() : monthKey();
  const filtered = records.filter((r) =>
    period === "daily" ? r.date === key : r.date.startsWith(key),
  );
  const summary = summarizeUsage(filtered);
  const quota = config
    ? checkQuota(records, { ...config, period })
    : null;

  const saveConfig = (next: QuotaConfig) => {
    saveQuotaConfig(next);
    setConfig(next);
  };

  return (
    <div className="quota-panel" role="region" aria-label={localize("billing.usage.ariaLabel", "Usage and Quotas")}>
      {null}
      <div className="quota-panel__head">
        <span className="quota-panel__title">{localize("billing.usage.localTitle", "Local Usage Monitor")}</span>
        <div className="quota-panel__period">
          {(["daily", "monthly"] as const).map((p) => (
            <button
              key={p}
              type="button"
              className={"quota-panel__period-btn" + (period === p ? " active" : "")}
              onClick={() => setPeriod(p)}
            >
              {p === "daily" ? localize("billing.usage.today", "Today") : localize("billing.usage.thisMonth", "This Month")}
            </button>
          ))}
        </div>
      </div>

      {null}
      <div className="quota-panel__stats">
        <div className="quota-panel__stat">
          <span className="quota-panel__stat-value">{summary.totalTokens.toLocaleString()}</span>
          <span className="quota-panel__stat-label">{localize("billing.usage.totalTokens", "Total Tokens")}</span>
        </div>
        <div className="quota-panel__stat">
          <span className="quota-panel__stat-value">{summary.count}</span>
          <span className="quota-panel__stat-label">{localize("billing.usage.callCount", "Requests")}</span>
        </div>
        {summary.totalCost > 0 && (
          <div className="quota-panel__stat">
            <span className="quota-panel__stat-value">${summary.totalCost.toFixed(4)}</span>
          <span className="quota-panel__stat-label">{localize("billing.usage.localEstimate", "Local Estimate (Non-Billing)")}</span>
          </div>
        )}
      </div>

      {account && (
        <div className="quota-panel__quota" data-testid="usage-quota-server-account">
          <div className="quota-panel__quota-head">
            <span>{localize("billing.usage.serverAccount", "Server Credits Account")} · {accountScope}</span>
            <span>{localize("billing.usage.availableCredits", "{0} available", account.available.toLocaleString())}</span>
          </div>
          <div className="quota-panel__models-title">
            {localize("billing.usage.balanceSummary", "Balance {0} · Reserved {1} · Lifetime Consumed {2}", account.balance.toLocaleString(), account.reserved.toLocaleString(), account.lifetimeConsumed.toLocaleString())}
          </div>
        </div>
      )}

      {null}
      {quota && (
        <div className="quota-panel__quota">
          <div className="quota-panel__quota-head">
            <span>{localize("billing.usage.quota", "Quota")}</span>
            <span className={"quota-panel__quota-pct" + (quota.exceeded ? " exceeded" : quota.nearLimit ? " near" : "")}>
              {quota.used.toLocaleString()} / {quota.limit.toLocaleString()} ({quota.pct}%)
            </span>
          </div>
          <div className="quota-panel__quota-bar">
            <div
              className={"quota-panel__quota-fill" + (quota.exceeded ? " exceeded" : quota.nearLimit ? " near" : "")}
              style={{ width: `${Math.min(100, quota.pct)}%` }}
            />
          </div>
          {quota.exceeded && <span className="quota-panel__quota-warn">{localize("billing.usage.exceeded", "Limit exceeded")}</span>}
          {quota.nearLimit && <span className="quota-panel__quota-warn">{localize("billing.usage.nearLimit", "Near limit")}</span>}
        </div>
      )}

      {null}
      {Object.keys(summary.byModel).length > 0 && (
        <div className="quota-panel__models">
          <div className="quota-panel__models-title">{localize("billing.usage.byModel", "By Model")}</div>
          {Object.entries(summary.byModel).map(([model, s]) => (
            <div key={model} className="quota-panel__model-row">
              <span className="quota-panel__model-name">{model}</span>
              <span className="quota-panel__model-tokens">{s.tokens.toLocaleString()} tokens</span>
              <span className="quota-panel__model-count">{localize("billing.usage.requestCount", "{0} calls", s.count)}</span>
              {s.cost > 0 && <span className="quota-panel__model-cost">${s.cost.toFixed(4)}</span>}
            </div>
          ))}
        </div>
      )}

      {null}
      <div className="quota-panel__config">
        <div className="quota-panel__config-title">{localize("billing.usage.localAlertSettings", "Local Alert Settings")}</div>
        <div className="quota-panel__config-row">
          <span>{localize("billing.usage.period", "Period")}</span>
          <Select
            aria-label={localize("billing.usage.period", "Period")}
            value={config?.period ?? "daily"}
            onValueChange={(val) => saveConfig({ ...(config ?? { tokenLimit: 100000, period: "daily" }), period: val as "daily" | "monthly" })}
          >
            <option value="daily">{localize("billing.usage.daily", "Daily")}</option>
            <option value="monthly">{localize("billing.usage.monthly", "Monthly")}</option>
          </Select>
        </div>
        <label className="quota-panel__config-row">
          <span>{localize("billing.usage.tokenLimit", "Token Limit")}</span>
          <input
            type="number"
            value={config?.tokenLimit ?? ""}
            placeholder={localize("billing.usage.unlimited", "Unlimited")}
            onChange={(e) => saveConfig({ ...(config ?? { period: "daily" }), tokenLimit: parseInt(e.target.value, 10) || 0 })}
          />
        </label>
      </div>
      <p className="settings-hint">{localize("billing.usage.sourceOfTruthHint", "For enterprise credit balances, actual usage, orders, and reconciliation, see Billing Account / Enterprise Billing / Cost Reconciliation; the server Gateway ledger is the single source of truth.")}</p>
    </div>
  );
}
