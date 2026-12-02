/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { localize } from "@ninide/nls";
import { Skeleton } from "@ninide/ui-primitives";
import { CreditCard, RefreshCw, ShoppingCart, Undo2, XCircle } from "lucide-react";
import {
  casdoorListBillingPlans,
  casdoorGetBillingSubscription,
  casdoorListBillingOrders,
  casdoorCreateBillingOrder,
  casdoorRefundBillingOrder,
  casdoorExpireBillingOrder,
  casdoorStatus,
  casdoorTenantHealth,
  casdoorGetSelectedCreditWalletId,
} from "@/lib/casdoor/casdoorClient";
import type { CasdoorBillingOrder, CasdoorBillingOrderStatus, CasdoorBillingPlan, CasdoorBillingSubscription } from "@ninide/auth-casdoor";
import type { CasdoorTenantHealth } from "@ninide/auth-casdoor";

function SectionShell({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="settings-section">
      <h2 className="settings-section__title">{title}</h2>
      {desc && <p className="settings-section__desc">{desc}</p>}
      <div className="settings-section__body">{children}</div>
    </div>
  );
}

const STATUS_LABEL: Record<CasdoorBillingOrderStatus, string> = {
  pending: "Pending",
  paid: "Paid",
  failed: "Failed",
  refunded: "Refunded",
  expired: "Expired",
  cancelled: "Cancelled",
};

function formatPrice(plan: CasdoorBillingPlan): string {
  const amount = plan.priceMinor / 100;
  return `${plan.currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function orderTotalAmount(order: CasdoorBillingOrder): string {
  return `${order.currency} ${(order.amountMinor / 100).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function describeError(error: unknown): string {
  if (!error) return localize("billing.common.operationFailed", "Operation failed");
  if (error instanceof Error) {
    return error.message.replace(/^Error:\s*/, "");
  }
  return String(error).replace(/^Error:\s*/, "");
}

export function BillingPanel() {
  const [plans, setPlans] = useState<CasdoorBillingPlan[]>([]);
  const [orders, setOrders] = useState<CasdoorBillingOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [busyOrderNo, setBusyOrderNo] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"refund" | "expire" | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [subject, setSubject] = useState<string | null>(null);
  const [tenantHealth, setTenantHealth] = useState<CasdoorTenantHealth | null>(null);
  const [subscription, setSubscription] = useState<CasdoorBillingSubscription | null>(null);
  const [selectedWalletId, setSelectedWalletId] = useState<string | undefined>();

  const reload = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const session = await casdoorStatus().catch(() => null);
      const activeTenantId = session?.tenantContext.activeTenantId;
      setTenantId(activeTenantId ?? null);
      setSubject(session?.identity?.subject ?? null);
      if (!activeTenantId) {
        setPlans([]);
        setOrders([]);
        setSubscription(null);
        return;
      }
      const [list, listOrders, currentSubscription, health, walletId] = await Promise.all([
        casdoorListBillingPlans().catch((error) => {
          setMessage({ kind: "warn", text: localize("billing.panel.plansLoadFailed", "Failed to load plans: {0}", describeError(error)) });
          return [] as CasdoorBillingPlan[];
        }),
        casdoorListBillingOrders(50).catch((error) => {
          setMessage({ kind: "warn", text: localize("billing.panel.ordersLoadFailed", "Failed to load orders: {0}", describeError(error)) });
          return [] as CasdoorBillingOrder[];
        }),
        casdoorGetBillingSubscription().catch(() => null),
        casdoorTenantHealth().catch(() => null),
        casdoorGetSelectedCreditWalletId().catch(() => undefined),
      ]);
      setPlans(list.filter((plan) => plan.active));
      setOrders(listOrders);
      setSubscription(currentSubscription);
      setTenantHealth((health && "tenantId" in health) ? health : null);
      setSelectedWalletId(walletId);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const orderById = useMemo(() => {
    const map = new Map<string, CasdoorBillingOrder>();
    for (const order of orders) map.set(order.orderNo, order);
    return map;
  }, [orders]);

  const handleCreate = useCallback(async (planId: string) => {
    setBusyPlanId(planId);
    try {
      const order = await casdoorCreateBillingOrder({
        planId,
        ...(selectedWalletId ? { walletId: selectedWalletId } : {}),
        idempotencyKey: `web:${planId}:${Date.now().toString(36)}`,
        expiresInSeconds: 1800,
      });
      await reload();
      setMessage({ kind: "ok", text: localize("billing.panel.orderCreated", "Order {0} created ({1})", order.orderNo, STATUS_LABEL[order.status]) });
    } catch (error) {
      setMessage({ kind: "err", text: describeError(error) });
    } finally {
      setBusyPlanId(null);
    }
  }, [reload, selectedWalletId]);

  const handleOrderAction = useCallback(async (orderNo: string, action: "refund" | "expire") => {
    setBusyOrderNo(orderNo);
    setBusyAction(action);
    try {
      const updated = action === "refund"
        ? await casdoorRefundBillingOrder(orderNo)
        : await casdoorExpireBillingOrder(orderNo);
      await reload();
      setMessage({
        kind: "ok",
        text: localize("billing.panel.orderUpdated", "Order {0} -> {1} ({2})", updated.orderNo, STATUS_LABEL[updated.status], orderTotalAmount(updated)),
      });
    } catch (error) {
      setMessage({ kind: "err", text: describeError(error) });
    } finally {
      setBusyOrderNo(null);
      setBusyAction(null);
    }
  }, [reload]);

  return (
    <SectionShell
      title={localize("billing.panel.title", "Enterprise Billing")}
      desc={localize("billing.panel.desc", "Browse plans, place orders for the current tenant, and track order statuses. Billing stays strongly consistent with the Gateway ledger; refunds and expirations write offsetting credit entries.")}
    >
      {!tenantId ? (
        <p className="settings-hint">{localize("billing.panel.signInRequired", "Sign in to your enterprise account and select a tenant first to view plans.")}</p>
      ) : (
        <p className="settings-hint">
          {localize("billing.common.currentTenant", "Current tenant")}: <strong>{tenantId}</strong>{subject ? ` · ${localize("billing.common.subject", "Subject")}: ${subject}` : ""} · {localize("billing.panel.creditTarget", "Top-up target")}: <strong data-testid="casdoor-billing-target">{selectedWalletId ? localize("billing.panel.sharedWallet", "Shared Wallet {0}", selectedWalletId) : localize("billing.panel.personalAccount", "Personal Credits Account")}</strong>
        </p>
      )}

      {tenantHealth && (tenantHealth.policy.maxTokensPerDay !== undefined || tenantHealth.policy.maxPointsPerDay !== undefined) && (
        <div className="account-section" data-testid="casdoor-billing-quota">
          <div className="account-section__header">
            <h3 className="account-section__title">{localize("billing.panel.tenantQuota", "Tenant Quotas")}</h3>
            <span className="settings-hint">
              {localize("billing.common.status", "Status")}: <strong>{tenantHealth.policy.status}</strong>
              {tenantHealth.policy.killSwitch ? <span className="settings-msg--err"> · {localize("billing.panel.circuitBroken", "Kill Switch Active")}</span> : null}
            </span>
          </div>
          {tenantHealth.policy.maxTokensPerDay !== undefined && (
            <p className="settings-hint">
              {localize("billing.panel.tokensToday", "Tokens today")}: <strong>{tenantHealth.policy.tokensUsedToday.toLocaleString()}</strong> / {tenantHealth.policy.maxTokensPerDay.toLocaleString()}
              {(() => {
                const ratio = tenantHealth.policy.maxTokensPerDay > 0
                  ? tenantHealth.policy.tokensUsedToday / tenantHealth.policy.maxTokensPerDay
                  : 0;
                const tone = ratio >= 1 ? "settings-msg--err" : ratio >= 0.8 ? "settings-msg--warn" : "";
                return <span className={tone}> · {localize("billing.panel.usedPercent", "{0}% used", (ratio * 100).toFixed(1))}</span>;
              })()}
            </p>
          )}
          {tenantHealth.policy.maxPointsPerDay !== undefined && (
            <p className="settings-hint">
              {localize("billing.panel.creditsToday", "Credits today")}: <strong>{tenantHealth.policy.pointsUsedToday.toLocaleString()}</strong> / {tenantHealth.policy.maxPointsPerDay.toLocaleString()}
              {tenantHealth.policy.pointsReservedToday ? ` · ${localize("billing.common.reserved", "Reserved")} ${tenantHealth.policy.pointsReservedToday.toLocaleString()}` : ""}
            </p>
          )}
          <p className="settings-hint">
            {localize("billing.panel.resourcesLabel", "Resources")}: {Object.entries(tenantHealth.resources).map(([kind, count]) => `${kind}=${count}`).join(" · ") || localize("billing.common.none", "None")}
            {" · "}{localize("billing.panel.activeSessions", "Active sessions")} {tenantHealth.activeSessions}{" · "}{localize("billing.panel.revokedMembers", "Revoked members")} {tenantHealth.revokedMembers}
          </p>
        </div>
      )}

      {subscription && subscription.status === "active" && (
        <div className="account-section" data-testid="casdoor-billing-subscription">
          <div className="account-section__header">
            <h3 className="account-section__title">{localize("billing.panel.activeSubscription", "Active Subscription")}</h3>
            <span className="settings-hint">{subscription.planId} · {subscription.orderNo}</span>
          </div>
            <p className="settings-hint">{localize("billing.panel.effectiveAt", "Started at")}: {new Date(subscription.startedAt).toLocaleString()}</p>
            {subscription.entitlementsExpiresAt && <p className="settings-hint">{localize("billing.panel.entitlementsExpire", "Entitlements expire at")}: {new Date(subscription.entitlementsExpiresAt).toLocaleString()}</p>}
          <p className="settings-hint">
            {localize("billing.panel.entitlementsSnapshot", "Entitlements snapshot")}: {subscription.entitlements.maxTokensPerDay !== undefined ? localize("billing.panel.dailyTokens", "{0} tokens/day", subscription.entitlements.maxTokensPerDay.toLocaleString()) : localize("billing.panel.unlimitedTokens", "Unlimited tokens")}
            {subscription.entitlements.maxPointsPerDay !== undefined ? ` · ${localize("billing.panel.dailyCredits", "{0} credits/day", subscription.entitlements.maxPointsPerDay.toLocaleString())}` : ` · ${localize("billing.panel.unlimitedCredits", "Unlimited credits")}`}
            {subscription.entitlements.newApiGroup ? ` · Group ${subscription.entitlements.newApiGroup}` : ""}
          </p>
        </div>
      )}

      <div className="account-section" data-testid="casdoor-billing-plans">
        <div className="account-section__header">
          <h3 className="account-section__title">
            <CreditCard size={16} /> {localize("billing.panel.planCatalog", "Plan Catalog")}
          </h3>
          <button className="settings-btn" onClick={reload} disabled={loading}>
            <RefreshCw size={14} /> {localize("billing.common.refresh", "Refresh")}
          </button>
        </div>
        {loading && plans.length === 0 ? (
          <div className="settings-hint" role="status" aria-busy="true">
            <Skeleton count={4} height={24} />
          </div>
        ) : plans.length === 0 ? (
          <p className="settings-hint">{localize("billing.panel.noActivePlans", "No active plans. Ask an administrator to configure tenant.billing.catalog.write permission.")}</p>
        ) : (
          <ul className="shortcuts-list" data-testid="casdoor-billing-plans-list">
            {plans.map((plan) => (
              <li key={plan.id} className="shortcuts-list__row">
                <div className="shortcuts-list__row-meta">
                  <span className="shortcuts-list__action">{plan.name} · {formatPrice(plan)}</span>
                  <span className="shortcuts-list__key">
                    {localize("billing.panel.creditsAmount", "{0} credits", plan.points.toLocaleString())}
                    {plan.pointsValidDays ? ` · ${localize("billing.panel.creditsValidDays", "Credits valid {0} days", plan.pointsValidDays)}` : ` · ${localize("billing.panel.creditsNoExpiry", "Credits never expire")}`}
                    {plan.entitlementsValidDays ? ` · ${localize("billing.panel.entitlementsValidDays", "Entitlements valid {0} days", plan.entitlementsValidDays)}` : ` · ${localize("billing.panel.entitlementsNoExpiry", "Entitlements never expire")}`}
                    {plan.description ? ` · ${plan.description}` : ""}
                  </span>
                  {plan.features.length > 0 && (
                    <span className="shortcuts-list__key">{localize("billing.panel.featuresLabel", "Features")}: {plan.features.join(", ")}</span>
                  )}
                </div>
                <button
                  className="settings-btn"
                  data-testid={`casdoor-billing-buy-${plan.id}`}
                  onClick={() => handleCreate(plan.id)}
                  disabled={busyPlanId === plan.id || !tenantId}
                >
                  <ShoppingCart size={14} /> {localize("billing.panel.orderNow", "Order")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="account-section" data-testid="casdoor-billing-orders">
        <div className="account-section__header">
          <h3 className="account-section__title">{localize("billing.panel.recentOrders", "Recent Orders")}</h3>
          <span className="settings-hint">{localize("billing.panel.orderCount", "{0} orders", orders.length)}</span>
        </div>
        {orders.length === 0 ? (
          <p className="settings-hint">{localize("billing.panel.noOrders", "No orders yet. Orders appear here after checkout so you can refund or mark them expired.")}</p>
        ) : (
          <ul className="shortcuts-list" data-testid="casdoor-billing-orders-list">
            {orders.map((order) => {
              const plan = plans.find((entry) => entry.id === order.planId);
              return (
                <li key={order.orderNo} className="shortcuts-list__row">
                  <div className="shortcuts-list__row-meta">
                    <span className="shortcuts-list__action">
                      {plan?.name ?? order.planId} · {orderTotalAmount(order)}
                    </span>
                    <span className="shortcuts-list__key">
                      {localize("billing.panel.orderNoLabel", "Order #")}: {order.orderNo} · {STATUS_LABEL[order.status]} · {localize("billing.panel.creditsAmount", "{0} credits", order.points.toLocaleString())}
                    </span>
                    <span className="shortcuts-list__key">{localize("billing.panel.topUpAccount", "Account")}: {order.walletId ? localize("billing.panel.sharedWallet", "Shared Wallet {0}", order.walletId) : localize("billing.panel.personalAccount", "Personal Credits Account")}</span>
                    {order.pointsValidDays && <span className="shortcuts-list__key">{localize("billing.panel.creditsValidity", "Credits validity")}: {localize("billing.panel.daysCount", "{0} days", order.pointsValidDays)}{order.pointsExpiresAt ? ` · ${localize("billing.panel.expiresAt", "Expires")} ${new Date(order.pointsExpiresAt).toLocaleString()}` : ` (${localize("billing.panel.calculatedAfterPayment", "calculated after payment")})`}</span>}
                    {order.entitlementsValidDays && <span className="shortcuts-list__key">{localize("billing.panel.entitlementsValidity", "Entitlements validity")}: {localize("billing.panel.daysCount", "{0} days", order.entitlementsValidDays)}{order.entitlementsExpiresAt ? ` · ${localize("billing.panel.expiresAt", "Expires")} ${new Date(order.entitlementsExpiresAt).toLocaleString()}` : ` (${localize("billing.panel.calculatedAfterPayment", "calculated after payment")})`}</span>}
                    <span className="shortcuts-list__key">
                      {localize("billing.panel.createdAt", "Created")} {new Date(order.createdAt).toLocaleString()} · {localize("billing.panel.expiresAt", "Expires")} {new Date(order.expiresAt).toLocaleString()}
                    </span>
                    {order.paidAt && <span className="shortcuts-list__key">{localize("billing.panel.paidAt", "Paid")} {new Date(order.paidAt).toLocaleString()}</span>}
                    {order.paymentId && <span className="shortcuts-list__key">{localize("billing.panel.channel", "Channel")}: {order.paymentChannel ?? "—"} · {localize("billing.panel.txnId", "Transaction")}: {order.paymentId}</span>}
                    {order.failureReason && <span className="shortcuts-list__key">{localize("billing.panel.failureReason", "Failure reason")}: {order.failureReason}</span>}
                  </div>
                  <div className="shortcuts-list__row-actions">
                    <button
                      className="settings-btn"
                      data-testid={`casdoor-billing-refund-${order.orderNo}`}
                      onClick={() => handleOrderAction(order.orderNo, "refund")}
                      disabled={order.status !== "paid" || busyOrderNo === order.orderNo}
                    >
                      <Undo2 size={14} /> {localize("billing.panel.refund", "Refund")}
                    </button>
                    <button
                      className="settings-btn settings-btn--ghost"
                      data-testid={`casdoor-billing-expire-${order.orderNo}`}
                      onClick={() => handleOrderAction(order.orderNo, "expire")}
                      disabled={order.status !== "pending" || busyOrderNo === order.orderNo}
                    >
                      <XCircle size={14} /> {localize("billing.panel.markExpired", "Mark Expired")}
                    </button>
                    {busyOrderNo === order.orderNo && busyAction && <span className="settings-hint">{localize("billing.panel.processing", "Processing…")}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {orderById.size === 0 && null}
      </div>

      {message && (
        <p
          className={`settings-msg ${message.kind === "ok" ? "settings-msg--ok" : message.kind === "warn" ? "settings-msg--warn" : "settings-msg--err"}`}
          data-testid="casdoor-billing-message"
          role={message.kind === "err" ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </SectionShell>
  );
}

export default BillingPanel;
