/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { BillingPanel } from "../components/BillingPanel";
export { CreditPricingPanel } from "../components/CreditPricingPanel";
export { CreditReconciliationPanel } from "../components/CreditReconciliationPanel";
export { CreditWalletPanel } from "../components/CreditWalletPanel";
export { UsageQuotaPanel } from "../components/UsageQuotaPanel";

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "placeholder.billing": { kind: "single"; scope: "root" };

    "placeholder.credit-pricing": { kind: "single"; scope: "root" };

    "placeholder.credit-reconciliation": { kind: "single"; scope: "root" };

    "placeholder.credit-wallet": { kind: "single"; scope: "root" };

    "placeholder.usage-quota": { kind: "single"; scope: "root" };
  }
}
