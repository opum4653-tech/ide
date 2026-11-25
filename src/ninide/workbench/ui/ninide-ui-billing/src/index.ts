 
















export { BillingPanel } from "./BillingPanel";
export { CreditPricingPanel } from "./CreditPricingPanel";
export { CreditReconciliationPanel } from "./CreditReconciliationPanel";
export { CreditWalletPanel } from "./CreditWalletPanel";
export { UsageQuotaPanel } from "./UsageQuotaPanel";


declare module "@ninide/ui-slots" {
  interface SlotMap {
     



    "placeholder.billing": { kind: "single"; scope: "root" };
     



    "placeholder.credit-pricing": { kind: "single"; scope: "root" };
     



    "placeholder.credit-reconciliation": { kind: "single"; scope: "root" };
     



    "placeholder.credit-wallet": { kind: "single"; scope: "root" };
     



    "placeholder.usage-quota": { kind: "single"; scope: "root" };
  }
}
