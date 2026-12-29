/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { localize } from "@app/nls";
import { RefreshButton, Select, SkeletonShapeBlock } from "@app/primitives";
import { casdoorGetSelectedCreditWalletCredits, casdoorGetSelectedCreditWalletId, casdoorListSelectedCreditWalletLedger, casdoorListCreditWallets, casdoorSelectCreditWallet, casdoorStatus } from "@/lib/casdoor/casdoorClient";
import type { CasdoorCreditAccount, CasdoorCreditLedgerEntry, CasdoorCreditWallet } from "@app/authCasdoor";

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message.replace(/^Error:\s*/, "");
  return String(error || localize("billing.common.operationFailed", "Operation failed")).replace(/^Error:\s*/, "");
}

export function CreditWalletPanel() {
  const [wallets, setWallets] = useState<CasdoorCreditWallet[]>([]);
  const [account, setAccount] = useState<CasdoorCreditAccount | null>(null);
  const [ledger, setLedger] = useState<CasdoorCreditLedgerEntry[]>([]);
  const [selectedWalletId, setSelectedWalletId] = useState<string | undefined>();
  const [tenantId, setTenantId] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const spendableWallets = (nextWallets: CasdoorCreditWallet[], subject: string | undefined, isAdmin: boolean, isTenantAdmin: boolean) => nextWallets.filter((wallet) => wallet.status === "active" && (isAdmin || isTenantAdmin || Boolean(subject && wallet.members?.some((member) => member.subject === subject && (member.role === "owner" || member.role === "spender")))));

  const reload = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const status = await casdoorStatus().catch(() => null);
      setTenantId(status?.tenantContext.activeTenantId);
      if (!status?.tenantContext.activeTenantId) {
        setWallets([]);
        setSelectedWalletId(undefined);
        return;
      }
      const [nextWallets, selected, nextAccount, nextLedger] = await Promise.all([casdoorListCreditWallets(), casdoorGetSelectedCreditWalletId(), casdoorGetSelectedCreditWalletCredits(), casdoorListSelectedCreditWalletLedger(8)]);
      const subject = status?.identity?.subject;
      const availableWallets = spendableWallets(nextWallets, subject, Boolean(status?.identity?.isAdmin), Boolean(status?.tenantContext.membership?.isTenantAdmin));
      setWallets(availableWallets);
      setSelectedWalletId(selected && availableWallets.some((wallet) => wallet.id === selected) ? selected : undefined);
      setAccount(nextAccount);
      setLedger(nextLedger);
    } catch (error) {
      setMessage({ kind: "err", text: localize("billing.wallet.loadFailed", "Failed to load shared wallets: {0}", describeError(error)) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const select = async (walletId: string) => {
    setSaving(true);
    setMessage(null);
    try {
      const result = await casdoorSelectCreditWallet(walletId || undefined);
      const status = await casdoorStatus().catch(() => null);
      setWallets(spendableWallets(result.wallets, status?.identity?.subject, Boolean(status?.identity?.isAdmin), Boolean(status?.tenantContext.membership?.isTenantAdmin)));
      setSelectedWalletId(result.selectedWalletId);
      const [nextAccount, nextLedger] = await Promise.all([casdoorGetSelectedCreditWalletCredits(), casdoorListSelectedCreditWalletLedger(8)]);
      setAccount(nextAccount);
      setLedger(nextLedger);
      setMessage({ kind: "ok", text: result.selectedWalletId ? localize("billing.wallet.selectedShared", "Future enterprise agent requests will bill this shared wallet.") : localize("billing.wallet.selectedPersonal", "Switched to personal credits account.") });
    } catch (error) {
      setMessage({ kind: "err", text: localize("billing.wallet.switchFailed", "Failed to switch shared wallet: {0}", describeError(error)) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-section" data-testid="credit-wallet-panel">
      <h2 className="settings-section__title"><Wallet size={16} /> {localize("billing.wallet.title", "Billing Account")}</h2>
      <p className="settings-section__desc">{localize("billing.wallet.desc", "Select the credits account used by the enterprise Agent workbench. Shared wallet permissions are verified by the Gateway, and personal usage stays isolated from shared wallet ledgers.")}</p>
      <div className="settings-section__body">
        {!tenantId ? <p className="settings-hint">{localize("billing.wallet.signInRequired", "Sign in and select an enterprise tenant first.")}</p> : (
          <>
            <p className="settings-hint">{localize("billing.common.currentTenant", "Current tenant")}: <strong>{tenantId}</strong></p>
            <div className="settings-actions">
              <div className="settings-field"><span className="settings-field__label">{localize("billing.wallet.accountLabel", "AI Billing Account")}</span>
                <Select
                  aria-label={localize("billing.wallet.accountLabel", "AI Billing Account")}
                  className="settings-input"
                  value={selectedWalletId ?? ""}
                  onValueChange={(val) => void select(val)}
                  disabled={loading || saving}
                  data-testid="credit-wallet-select"
                  align="left"
                >
                  <option value="">{localize("billing.panel.personalAccount", "Personal Credits Account")}</option>
                  {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name} ({wallet.id})</option>)}
                </Select>
              </div>
              <RefreshButton variant="unstyled" className="settings-btn" iconSize={14} onRefresh={reload} loading={loading} disabled={loading || saving}>{" "}{loading ? localize("billing.common.loading", "Loading…") : localize("billing.common.refresh", "Refresh")}</RefreshButton>
            </div>
            {loading && !account ? (
              <div role="status" aria-busy="true">
                <SkeletonShapeBlock shape="entry-list" count={4} />
              </div>
            ) : account && <div className="settings-stats" data-testid="credit-wallet-account">
              <div><span className="settings-hint">{localize("billing.wallet.balance", "Account Balance")}</span><strong>{localize("billing.panel.creditsAmount", "{0} credits", account.balance.toLocaleString())}</strong></div>
              <div><span className="settings-hint">{localize("billing.common.reserved", "Reserved")}</span><strong>{localize("billing.panel.creditsAmount", "{0} credits", account.reserved.toLocaleString())}</strong></div>
              <div><span className="settings-hint">{localize("billing.wallet.available", "Available Balance")}</span><strong>{localize("billing.panel.creditsAmount", "{0} credits", account.available.toLocaleString())}</strong></div>
              <div><span className="settings-hint">{localize("billing.wallet.lifetimeConsumed", "Total Consumed")}</span><strong>{localize("billing.panel.creditsAmount", "{0} credits", account.lifetimeConsumed.toLocaleString())}</strong></div>
            </div>}
            {ledger.length > 0 && <div className="settings-ledger" data-testid="credit-wallet-ledger">
              <span className="settings-field__label">{localize("billing.wallet.recentLedger", "Recent Ledger")}</span>
              {ledger.map((entry) => <div className="settings-ledger__row" key={entry.id}><span>{ledgerTypeLabel(entry.type)}{entry.model ? ` · ${entry.model}` : ""}</span><strong>{entry.type === "consume" || entry.type === "reservation" ? "-" : "+"}{entry.amount.toLocaleString()}</strong></div>)}
            </div>}
            {wallets.length === 0 && <p className="settings-hint">{localize("billing.wallet.noSharedWallets", "No shared wallets are available for this account; a tenant admin can create one in the Gateway and add members.")}</p>}
          </>
        )}
        {message && <p className={`settings-msg settings-msg--${message.kind === "ok" ? "ok" : message.kind === "warn" ? "warn" : "err"}`} role={message.kind === "err" ? "alert" : "status"} data-testid="credit-wallet-message">{message.text}</p>}
      </div>
    </div>
  );
}

function ledgerTypeLabel(type: CasdoorCreditLedgerEntry["type"]): string {
  return ({ grant: "Grant", purchase: "Purchase", consume: "Consume", refund: "Refund", expire: "Expire", adjustment: "Adjustment", reservation: "Reserve", release: "Release" })[type];
}

export default CreditWalletPanel;
