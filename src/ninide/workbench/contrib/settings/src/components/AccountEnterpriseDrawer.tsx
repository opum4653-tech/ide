/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState, type ComponentType } from "react";
import { localize } from "@ninide/nls";
import { Button } from "@ninide/ui-primitives";
import { useSlotComponents } from "@ninide/ui-runtime/client";
import {
  BillingPanel,
  CreditPricingPanel,
  CreditReconciliationPanel,
  CreditWalletPanel,
} from "@ninide/ui-billing";
import {
  AccountLinkingPanel,
  GatewayHealthPanel,
  SessionManagementPanel,
  TenantMembersPanel,
  TenantPolicyPanel,
  TokenIntrospectionPanel,
  WebhookSubscriptionPanel,
} from "@ninide/ui-account";
import type { AccountSubTab } from "../controller/settingsNav";

export interface CasdoorConfigDraft {
  issuer: string;
  clientId: string;
  redirectUri: string;
  smsProviderHint: string;
  wechatProviderHint: string;
}

export function CasdoorConfigForm({
  draft,
  onChange,
  onSave,
  onCancel,
}: {
  draft: CasdoorConfigDraft;
  onChange: (next: CasdoorConfigDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="settings-inline-drawer" data-testid="casdoor-config-form">
      <div className="settings-fields">
        <label className="settings-field">
          <span>Issuer / Server URL</span>
          <input
            value={draft.issuer}
            onChange={(e) => onChange({ ...draft, issuer: e.target.value })}
            placeholder="https://casdoor.example.com"
          />
        </label>
        <label className="settings-field">
          <span>Application Client ID</span>
          <input
            value={draft.clientId}
            onChange={(e) => onChange({ ...draft, clientId: e.target.value })}
            placeholder={localize("settings.casdoor.clientIdPlaceholder", "Casdoor application clientId")}
          />
        </label>
        <label className="settings-field">
          <span>Redirect URI</span>
          <input
            value={draft.redirectUri}
            onChange={(e) => onChange({ ...draft, redirectUri: e.target.value })}
            placeholder="casdoor://localhost/callback"
          />
        </label>
        <label className="settings-field">
          <span>{localize("settings.casdoor.smsProviderLabel", "SMS Provider Hint")}</span>
          <input
            value={draft.smsProviderHint}
            onChange={(e) => onChange({ ...draft, smsProviderHint: e.target.value })}
            placeholder="Verification code"
          />
        </label>
        <label className="settings-field">
          <span>{localize("settings.casdoor.wechatProviderLabel", "WeChat Provider Hint")}</span>
          <input
            value={draft.wechatProviderHint}
            onChange={(e) => onChange({ ...draft, wechatProviderHint: e.target.value })}
            placeholder="Wechat"
          />
        </label>
      </div>
      <div className="settings-actions">
        <Button size="sm" variant="primary" onClick={onSave}>
          {localize("settings.casdoor.saveConfigBtn", "Save Config")}
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>
          {localize("settings.casdoor.cancel", "Cancel")}
        </Button>
      </div>
    </div>
  );
}

export function AccountEnterpriseDrawer({
  activeTab,
  onTabChange,
}: {
  activeTab: AccountSubTab;
  onTabChange: (next: AccountSubTab) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const billingSlot = useSlotComponents("placeholder.billing")[0] as ComponentType<unknown> | undefined;
  const pricingSlot = useSlotComponents("placeholder.credit-pricing")[0] as ComponentType<unknown> | undefined;
  const reconciliationSlot = useSlotComponents("placeholder.credit-reconciliation")[0] as ComponentType<unknown> | undefined;
  const walletSlot = useSlotComponents("placeholder.credit-wallet")[0] as ComponentType<unknown> | undefined;

  const BillingImpl = billingSlot ?? BillingPanel;
  const PricingImpl = pricingSlot ?? CreditPricingPanel;
  const ReconciliationImpl = reconciliationSlot ?? CreditReconciliationPanel;
  const WalletImpl = walletSlot ?? CreditWalletPanel;

  const tabs: { id: AccountSubTab; label: string }[] = [
    { id: "billing", label: localize("settings.account.tabBilling", "Billing & Credits") },
    { id: "sessions", label: localize("settings.account.tabSessions", "Sessions & Tokens") },
    { id: "tenant", label: localize("settings.account.tabTenant", "Tenant & Policy") },
    { id: "webhooks", label: localize("settings.account.tabWebhooks", "Webhooks & Health") },
  ];

  return (
    <div className="settings-group" data-testid="account-enterprise-drawer">
      <div className="settings-group__row">
        <div className="settings-group__info">
          <div className="settings-group__title">
            {localize("settings.account.enterpriseHeading", "Enterprise Billing, Sessions & Governance")}
          </div>
          <div className="settings-group__desc">
            {localize("settings.account.enterpriseDesc", "Manage credit wallet, device sessions, tenant policies, webhooks, and gateway health.")}
          </div>
        </div>
        <div className="settings-group__control">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? localize("settings.general.hide", "Hide") : localize("settings.general.show", "Show")}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="settings-enterprise-body">
          <div className="settings-segmented-tabs" role="tablist">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={
                  "settings-segmented-tabs__btn" +
                  (activeTab === tab.id ? " settings-segmented-tabs__btn--active" : "")
                }
                onClick={() => onTabChange(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="settings-enterprise-panel">
            {activeTab === "billing" ? (
              <div className="settings-enterprise-stack">
                <CreditWalletSection WalletImpl={WalletImpl} />
                <BillingImpl />
                <PricingImpl />
                <ReconciliationImpl />
              </div>
            ) : activeTab === "sessions" ? (
              <div className="settings-enterprise-stack">
                <SessionManagementPanel />
                <TokenIntrospectionPanel />
                <AccountLinkingPanel />
              </div>
            ) : activeTab === "tenant" ? (
              <div className="settings-enterprise-stack">
                <TenantMembersPanel />
                <TenantPolicyPanel />
              </div>
            ) : (
              <div className="settings-enterprise-stack">
                <WebhookSubscriptionPanel />
                <GatewayHealthPanel />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CreditWalletSection({ WalletImpl }: { WalletImpl: ComponentType<unknown> }) {
  return <WalletImpl />;
}
