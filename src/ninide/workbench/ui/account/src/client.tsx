/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@ninide/ui-slots";
import { AccountLinkingPanel } from "./AccountLinkingPanel";
import { GatewayHealthPanel } from "./GatewayHealthPanel";
import { SessionManagementPanel } from "./SessionManagementPanel";
import { TenantMembersPanel } from "./TenantMembersPanel";
import { TenantPolicyPanel } from "./TenantPolicyPanel";
import { TokenIntrospectionPanel } from "./TokenIntrospectionPanel";
import { WebhookSubscriptionPanel } from "./WebhookSubscriptionPanel";

interface PanelEntry {
   
  key: string;
   
  legacySlot: string;
  component: React.ComponentType<Record<string, unknown>>;
}

const PANELS: PanelEntry[] = [
  { key: "account-linking",      legacySlot: "placeholder.account-linking",      component: AccountLinkingPanel as never },
  { key: "gateway-health",       legacySlot: "placeholder.gateway-health",       component: GatewayHealthPanel as never },
  { key: "session-management",   legacySlot: "placeholder.session-management",   component: SessionManagementPanel as never },
  { key: "tenant-members",       legacySlot: "placeholder.tenant-members",       component: TenantMembersPanel as never },
  { key: "tenant-policy",        legacySlot: "placeholder.tenant-policy",        component: TenantPolicyPanel as never },
  { key: "token-introspection",  legacySlot: "placeholder.token-introspection",  component: TokenIntrospectionPanel as never },
  { key: "webhook-subscription", legacySlot: "placeholder.webhook-subscription", component: WebhookSubscriptionPanel as never },
];

const KEYED_SLOT = "placeholder.account";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposers: Array<() => void> = [];

  for (const p of PANELS) {
     
    disposers.push(
      ctx.slots.register(
        {
          name: KEYED_SLOT,
          kind: "keyed",
          key: p.key,
          scope: "root",
          registrant: "@ninide/ui-account",
        },
        p.component as never
      )
    );
     
    disposers.push(
      ctx.slots.register(
        {
          name: p.legacySlot,
          kind: "single",
          scope: "root",
          registrant: "@ninide/ui-account",
        },
        p.component as never
      )
    );
  }

  return () => {
    for (let i = disposers.length - 1; i >= 0; i--) disposers[i]();
  };
}
