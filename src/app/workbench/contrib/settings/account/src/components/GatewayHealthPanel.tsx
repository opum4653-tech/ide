/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle } from "lucide-react";
import { localize } from "@app/nls";
import { RefreshButton, SkeletonShapeBlock } from "@app/primitives";
import {
  casdoorGatewayHealth,
  casdoorTenantHealth,
  casdoorStatus,
} from "@/lib/casdoor/casdoorClient";
import type {
  CasdoorGatewayHealth,
  CasdoorTenantHealth,
} from "@app/authCasdoor/renderer";

function SectionShell({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="settings-section">
      <h2 className="settings-section__title">{title}</h2>
      {desc && <p className="settings-section__desc">{desc}</p>}
      <div className="settings-section__body">{children}</div>
    </div>
  );
}

function describeError(error: unknown): string {
  if (!error) return localize("account.gateway.loadFailed", "Load failed");
  if (error instanceof Error) return error.message.replace(/^Error:\s*/, "");
  return String(error).replace(/^Error:\s*/, "");
}

function StatusBadge({ ok, testIdPrefix }: { ok: boolean; testIdPrefix: string }) {
  return (
    <span
      className={`account-badge ${ok ? "account-badge--ok" : "account-badge--err"}`}
      data-testid={`${testIdPrefix}-${ok ? "ok" : "down"}`}
    >
      {ok ? "ok" : "down"}
    </span>
  );
}

function formatTimestamp(value: string | undefined): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
}

export function GatewayHealthPanel() {
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [gateway, setGateway] = useState<CasdoorGatewayHealth | null>(null);
  const [tenant, setTenant] = useState<CasdoorTenantHealth | null>(null);
  const [gatewayConfigured, setGatewayConfigured] = useState<boolean>(true);
  const [tenantConfigured, setTenantConfigured] = useState<boolean>(true);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const session = await casdoorStatus().catch(() => null);
      setTenantId(session?.tenantContext.activeTenantId ?? null);

      const gwRaw = await casdoorGatewayHealth().catch((error) => {
        setMessage({ kind: "warn", text: localize("account.gateway.gatewayLoadFailed", "Failed to load Gateway health: {0}", describeError(error)) });
        return null;
      });
      if (gwRaw && "configured" in gwRaw && gwRaw.configured === false) {
        setGateway(null);
        setGatewayConfigured(false);
      } else if (gwRaw) {
        setGateway(gwRaw as CasdoorGatewayHealth);
        setGatewayConfigured(true);
      } else {
        setGateway(null);
        setGatewayConfigured(true);
      }

      if (session?.tenantContext.activeTenantId) {
        const tnRaw = await casdoorTenantHealth().catch((error) => {
          setMessage({ kind: "warn", text: localize("account.gateway.tenantLoadFailed", "Failed to load tenant health: {0}", describeError(error)) });
          return null;
        });
        if (tnRaw && "configured" in tnRaw && tnRaw.configured === false) {
          setTenant(null);
          setTenantConfigured(false);
        } else if (tnRaw) {
          setTenant(tnRaw as CasdoorTenantHealth);
          setTenantConfigured(true);
        } else {
          setTenant(null);
          setTenantConfigured(true);
        }
      } else {
        setTenant(null);
        setTenantConfigured(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const tokenUsage = useMemo(() => {
    if (!tenant) return null;
    const used = tenant.policy.tokensUsedToday;
    const limit = tenant.policy.maxTokensPerDay;
    if (typeof limit !== "number" || limit <= 0) return { used, limit: null as number | null };
    return { used, limit, ratio: Math.min(1, used / limit) };
  }, [tenant]);

  const budgetLabel = (budget: NonNullable<CasdoorTenantHealth["budgets"]>["tokens"] | undefined, unit: string) => {
    if (!budget || budget.status === "unlimited") return localize("account.gateway.unlimitedUnit", "{0} unlimited", unit);
    const utilization = typeof budget.utilizationPercent === "number" ? ` (${budget.utilizationPercent}%)` : "";
    return `${budget.committed} / ${budget.limit} ${unit}${utilization}`;
  };

  return (
    <SectionShell
      title={localize("account.gateway.title", "Gateway & Tenant Health")}
      desc={localize("account.gateway.desc", "Inspect the global runtime status of Casdoor Resource Gateway, plus the current tenant's policy, resource distribution, revoked members, active sessions, and SIEM delivery config.")}
    >
      {!tenantId ? (
        <p className="settings-hint">{localize("account.gateway.signInRequired", "Sign in and select a tenant first to view gateway health.")}</p>
      ) : (
        <p className="settings-hint">{localize("account.common.currentTenant", "Current tenant")}: <strong>{tenantId}</strong></p>
      )}

      <div className="settings-actions">
        <RefreshButton variant="unstyled" className="settings-btn" iconSize={14} onRefresh={reload} loading={loading} disabled={loading}>
          {" "}{localize("account.common.refresh", "Refresh")}
        </RefreshButton>
      </div>

      {!gatewayConfigured ? (
        <div className="account-section" data-testid="gateway-health-gateway-section">
          <div className="account-section__header">
            <h3 className="account-section__title">
              <Activity size={16} /> {localize("account.gateway.gatewayHeading", "Gateway Health")}
            </h3>
          </div>
          <p className="settings-hint" data-testid="gateway-health-gateway-unconfigured">
            <AlertTriangle size={12} /> {localize("account.gateway.gatewayUnconfigured", "Gateway is not configured: enter your Resource Gateway instance URL in baseUrl for @app/authCasdoor (resource-backend) first.")}
          </p>
        </div>
      ) : gateway ? (
        <div className="account-section" data-testid="gateway-health-gateway-section">
          <div className="account-section__header">
            <h3 className="account-section__title">
              <Activity size={16} /> {localize("account.gateway.gatewayHeading", "Gateway Health")}
            </h3>
            <StatusBadge ok={gateway.ok} testIdPrefix="gateway-health-badge" />
          </div>
          <ul className="shortcuts-list">
            <li className="shortcuts-list__row" data-testid="gateway-health-row-store">
              <span className="shortcuts-list__action">{localize("account.gateway.store", "Storage Backend")}</span>
              <span className="shortcuts-list__key">{gateway.store}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="gateway-health-row-version">
              <span className="shortcuts-list__action">{localize("account.gateway.version", "Version")}</span>
              <span className="shortcuts-list__key">{gateway.version}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="gateway-health-row-latency">
              <span className="shortcuts-list__action">{localize("account.gateway.latency", "Latency")}</span>
              <span className="shortcuts-list__key">{gateway.latencyMs} ms</span>
            </li>
            {gateway.error && (
              <li className="shortcuts-list__row" data-testid="gateway-health-row-error">
                <span className="shortcuts-list__action">{localize("account.gateway.error", "Error")}</span>
                <span className="shortcuts-list__key">{gateway.error}</span>
              </li>
            )}
          </ul>
        </div>
      ) : loading ? (
        <div className="account-section" role="status" aria-busy="true">
          <SkeletonShapeBlock shape="entry-list" count={4} />
        </div>
      ) : (
        <p className="settings-hint" data-testid="gateway-health-gateway-empty">{localize("account.gateway.gatewayEmpty", "No Gateway health data available.")}</p>
      )}

      {!tenantConfigured ? (
        <div className="account-section" data-testid="gateway-health-tenant-section">
          <div className="account-section__header">
            <h3 className="account-section__title">
              <Activity size={16} /> {localize("account.gateway.tenantHeading", "Tenant Health")}
            </h3>
          </div>
          <p className="settings-hint" data-testid="gateway-health-tenant-unconfigured">
            <AlertTriangle size={12} /> {localize("account.gateway.noTenantSelected", "No tenant selected; cannot fetch tenant-level health.")}
          </p>
        </div>
      ) : tenant ? (
        <div className="account-section" data-testid="gateway-health-tenant-section">
          <div className="account-section__header">
            <h3 className="account-section__title">
              <Activity size={16} /> {localize("account.gateway.tenantHeadingWithId", "Tenant Health · {0}", tenant.tenantId)}
            </h3>
            <StatusBadge ok={tenant.ok} testIdPrefix="gateway-health-tenant-badge" />
          </div>
          <ul className="shortcuts-list">
            <li className="shortcuts-list__row" data-testid="gateway-health-tenant-policy-status">
              <span className="shortcuts-list__action">{localize("account.gateway.policyStatus", "Policy Status")}</span>
              <span className="shortcuts-list__key">
                {tenant.policy.status}
                {tenant.policy.killSwitch ? " · KILL SWITCH ON" : ""}
              </span>
            </li>
            <li className="shortcuts-list__row" data-testid="gateway-health-tenant-quota">
              <span className="shortcuts-list__action">{localize("account.gateway.dailyTokenQuota", "Daily Token Quota")}</span>
              <span className="shortcuts-list__key">
                {tokenUsage?.limit
                  ? `${tenant.policy.tokensUsedToday} / ${tokenUsage.limit} (${Math.round((tokenUsage.ratio ?? 0) * 100)}%)`
                  : `${tenant.policy.tokensUsedToday} / ${localize("account.gateway.unlimited", "Unlimited")}`}
              </span>
            </li>
            {tenant.policy.maxPointsPerDay !== undefined && (
              <li className="shortcuts-list__row" data-testid="gateway-health-tenant-points-quota">
                <span className="shortcuts-list__action">{localize("account.gateway.dailyPointsBudget", "Daily Credits Budget")}</span>
                <span className="shortcuts-list__key">
                  {tenant.policy.pointsUsedToday} / {tenant.policy.maxPointsPerDay}
                  {tenant.policy.pointsReservedToday ? ` · ${localize("account.gateway.reserved", "Reserved")} ${tenant.policy.pointsReservedToday}` : ""}
                </span>
              </li>
            )}
            {tenant.budgets && <>
              <li className="shortcuts-list__row" data-testid="gateway-health-tenant-token-budget">
                <span className="shortcuts-list__action">{localize("account.gateway.tokenBudgetRisk", "Token Budget Risk")}</span>
                <span className="shortcuts-list__key">{budgetLabel(tenant.budgets.tokens, "tokens")} · {tenant.budgets.tokens.status}</span>
              </li>
              <li className="shortcuts-list__row" data-testid="gateway-health-tenant-points-budget">
                <span className="shortcuts-list__action">{localize("account.gateway.pointsBudgetRisk", "Credits Budget Risk")}</span>
                <span className="shortcuts-list__key">{budgetLabel(tenant.budgets.points, localize("account.gateway.pointsUnit", "credits"))} · {tenant.budgets.points.status}</span>
              </li>
            </>}
            <li className="shortcuts-list__row" data-testid="gateway-health-tenant-allowlists">
              <span className="shortcuts-list__action">{localize("account.gateway.allowlists", "Allowlists")}</span>
              <span className="shortcuts-list__key">
                {localize("account.gateway.modelsCount", "Models")} {tenant.policy.modelAllowlist} · MCP {tenant.policy.mcpAllowlist}
              </span>
            </li>
            <li className="shortcuts-list__row" data-testid="gateway-health-tenant-resources">
              <span className="shortcuts-list__action">{localize("account.gateway.resources", "Resource Distribution")}</span>
              <span className="shortcuts-list__key">
                {Object.keys(tenant.resources).length === 0
                  ? "—"
                  : Object.entries(tenant.resources)
                      .map(([type, count]) => `${type}=${count}`)
                      .join(" · ")}
              </span>
            </li>
            <li className="shortcuts-list__row" data-testid="gateway-health-tenant-revoked-members">
              <span className="shortcuts-list__action">{localize("account.gateway.revokedMembers", "Revoked Members")}</span>
              <span className="shortcuts-list__key">{tenant.revokedMembers}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="gateway-health-tenant-active-sessions">
              <span className="shortcuts-list__action">{localize("account.gateway.activeSessions", "Active Sessions")}</span>
              <span className="shortcuts-list__key">{tenant.activeSessions}</span>
            </li>
            <li className="shortcuts-list__row" data-testid="gateway-health-tenant-siem">
              <span className="shortcuts-list__action">{localize("account.gateway.siemDelivery", "SIEM Delivery")}</span>
              <span className="shortcuts-list__key">
                {tenant.siem
                  ? `${tenant.siem.kind}${tenant.siem.endpoint ? ` · ${tenant.siem.endpoint}` : ""}${tenant.siem.filePath ? ` · ${tenant.siem.filePath}` : ""}`
                  : localize("account.gateway.unconfigured", "Not configured")}
              </span>
            </li>
            <li className="shortcuts-list__row" data-testid="gateway-health-tenant-at">
              <span className="shortcuts-list__action">{localize("account.gateway.sampledAt", "Sampled At")}</span>
              <span className="shortcuts-list__key">{formatTimestamp(tenant.at)}</span>
            </li>
          </ul>
        </div>
      ) : loading ? (
        <div className="account-section" role="status" aria-busy="true">
          <SkeletonShapeBlock shape="entry-list" count={4} />
        </div>
      ) : (
        <p className="settings-hint" data-testid="gateway-health-tenant-empty">{localize("account.gateway.tenantEmpty", "No tenant health data available.")}</p>
      )}

      {message && (
        <p
          className={`settings-msg ${message.kind === "ok" ? "settings-msg--ok" : message.kind === "warn" ? "settings-msg--warn" : "settings-msg--err"}`}
          data-testid="gateway-health-message"
          role={message.kind === "err" ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </SectionShell>
  );
}

export default GatewayHealthPanel;
