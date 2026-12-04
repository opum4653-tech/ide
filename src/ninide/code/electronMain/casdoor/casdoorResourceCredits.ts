/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  CasdoorBillingOrder,
  CasdoorBillingOrderInput,
  CasdoorBillingPlan,
  CasdoorBillingPlanInput,
  CasdoorBillingSubscription,
  CasdoorCreditAccount,
  CasdoorCreditLedgerEntry,
  CasdoorCreditPricing,
  CasdoorCreditQuote,
  CasdoorCreditWallet,
  CasdoorReconciliationExport,
  CasdoorReconciliationReport,
} from "@ninide/auth-casdoor";
import { casdoorAuth } from "./casdoorAuth";
import { activeContext, persistWalletSelection, readWalletSelections, type CasdoorRemoteContext } from "./casdoorResourceStore";

export interface CreditWalletSelectionState {
  selectedWalletByContext: Map<string, string>;
  loadedWalletSelectionContexts: Set<string>;
}

export interface ResourceCreditHost {
  creditContext(): CasdoorRemoteContext;
  assertCreditPermission(action: "read" | "write"): void;
  assertBillingCatalogPermission(): void;
}

function walletContextKey(): string {
  const { tenantId, subject } = activeContext();
  return `${tenantId}::${subject}`;
}

export function canSpendCreditWallet(wallet: CasdoorCreditWallet): boolean {
  const status = casdoorAuth.status();
  if (status.identity?.isAdmin || status.tenantContext.membership?.isTenantAdmin) return true;
  const subject = status.identity?.subject;
  return Boolean(subject && wallet.members?.some((member) => member.subject === subject && (member.role === "owner" || member.role === "spender")));
}

export function getSelectedWalletIdFromState(state: CreditWalletSelectionState): string | undefined {
  try {
    const contextKey = walletContextKey();
    if (!state.loadedWalletSelectionContexts.has(contextKey)) {
      state.loadedWalletSelectionContexts.add(contextKey);
      void readWalletSelections().then((selections) => {
        const persisted = selections[contextKey];
        if (persisted) state.selectedWalletByContext.set(contextKey, persisted);
      });
    }
    return state.selectedWalletByContext.get(contextKey);
  } catch {
    return undefined;
  }
}

export async function getSelectedCreditWalletCreditsFromHost(host: ResourceCreditHost, state: CreditWalletSelectionState): Promise<CasdoorCreditAccount> {
  const remote = host.creditContext();
  host.assertCreditPermission("read");
  const walletId = getSelectedWalletIdFromState(state);
  if (!walletId) return remote.backend.getCredits(remote.token, remote.tenantId);
  const wallets = await remote.backend.listCreditWallets(remote.token, remote.tenantId);
  const wallet = wallets.find((entry) => entry.id === walletId && entry.status === "active" && canSpendCreditWallet(entry));
  if (!wallet) {
    state.selectedWalletByContext.delete(walletContextKey());
    return remote.backend.getCredits(remote.token, remote.tenantId);
  }
  return remote.backend.getCreditWalletCredits(remote.token, remote.tenantId, wallet.id);
}

export async function listSelectedCreditWalletLedgerFromHost(host: ResourceCreditHost, state: CreditWalletSelectionState, limit = 100): Promise<CasdoorCreditLedgerEntry[]> {
  const remote = host.creditContext();
  host.assertCreditPermission("read");
  const walletId = getSelectedWalletIdFromState(state);
  if (!walletId) return remote.backend.listCreditLedger(remote.token, remote.tenantId, limit);
  const wallets = await remote.backend.listCreditWallets(remote.token, remote.tenantId);
  const wallet = wallets.find((entry) => entry.id === walletId && entry.status === "active" && canSpendCreditWallet(entry));
  if (!wallet) return remote.backend.listCreditLedger(remote.token, remote.tenantId, limit);
  return remote.backend.listCreditWalletLedger(remote.token, remote.tenantId, wallet.id, limit);
}

export async function selectCreditWalletFromHost(
  host: ResourceCreditHost,
  state: CreditWalletSelectionState,
  walletId?: string,
): Promise<{ selectedWalletId?: string; wallets: CasdoorCreditWallet[] }> {
  const remote = host.creditContext();
  host.assertCreditPermission("read");
  const wallets = await remote.backend.listCreditWallets(remote.token, remote.tenantId);
  const normalized = walletId?.trim();
  const contextKey = walletContextKey();
  const previous = getSelectedWalletIdFromState(state);
  if (!normalized) {
    state.selectedWalletByContext.delete(contextKey);
    await persistWalletSelection(contextKey, undefined);
    return { wallets };
  }
  const wallet = wallets.find((entry) => entry.id === normalized && entry.status === "active" && canSpendCreditWallet(entry));
  if (!wallet) throw new Error("Shared wallet does not exist, is unavailable, or cannot be accessed by this account");
  state.selectedWalletByContext.set(contextKey, wallet.id);
  try {
    await persistWalletSelection(contextKey, wallet.id);
  } catch (error) {
    if (previous) state.selectedWalletByContext.set(contextKey, previous);
    else state.selectedWalletByContext.delete(contextKey);
    throw new Error(`Failed to save shared wallet selection: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { selectedWalletId: wallet.id, wallets };
}

export function buildCreditAndBillingOperations(host: ResourceCreditHost, state: CreditWalletSelectionState) {
  return {
    getSelectedWalletId: () => getSelectedWalletIdFromState(state),
    getSelectedCreditWalletId: () => {
      host.assertCreditPermission("read");
      host.creditContext();
      return getSelectedWalletIdFromState(state);
    },
    listCreditWallets: async (): Promise<CasdoorCreditWallet[]> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.listCreditWallets(remote.token, remote.tenantId);
    },
    getSelectedCreditWalletCredits: () => getSelectedCreditWalletCreditsFromHost(host, state),
    listSelectedCreditWalletLedger: (limit = 100) => listSelectedCreditWalletLedgerFromHost(host, state, limit),
    selectCreditWallet: (walletId?: string) => selectCreditWalletFromHost(host, state, walletId),
    getCredits: async (subject?: string): Promise<CasdoorCreditAccount> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.getCredits(remote.token, remote.tenantId, subject);
    },
    listCreditLedger: async (limit = 100, subject?: string): Promise<CasdoorCreditLedgerEntry[]> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.listCreditLedger(remote.token, remote.tenantId, limit, subject);
    },
    getCreditReconciliation: async (since?: string, until?: string, walletId?: string): Promise<CasdoorReconciliationReport> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.getCreditReconciliation(remote.token, remote.tenantId, since, until, walletId);
    },
    getCreditReconciliationExport: async (since?: string, until?: string, walletId?: string): Promise<CasdoorReconciliationExport> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.getCreditReconciliationExport(remote.token, remote.tenantId, since, until, walletId);
    },
    listCreditPricing: async (): Promise<CasdoorCreditPricing[]> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.listCreditPricing(remote.token, remote.tenantId);
    },
    quoteCredits: async (input: { model: string; promptTokens: number; completionTokens: number }): Promise<CasdoorCreditQuote> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.quoteCredits(remote.token, remote.tenantId, input);
    },
    updateCreditPricing: async (input: Omit<CasdoorCreditPricing, "updatedAt" | "updatedBy">): Promise<CasdoorCreditPricing> => {
      const remote = host.creditContext();
      host.assertCreditPermission("write");
      return remote.backend.updateCreditPricing(remote.token, remote.tenantId, input);
    },
    grantCredits: async (input: { subject?: string; amount: number; type?: "grant"; reason?: string; validDays?: number; idempotencyKey: string }) => {
      const remote = host.creditContext();
      host.assertCreditPermission("write");
      return remote.backend.grantCredits(remote.token, remote.tenantId, input);
    },
    issueWelcomeCredit: async (input: { subject?: string; idempotencyKey: string }) => {
      const remote = host.creditContext();
      host.assertCreditPermission("write");
      return remote.backend.issueWelcomeCredit(remote.token, remote.tenantId, input);
    },
    reserveCredits: async (input: { amount?: number; model?: string; promptTokens?: number; completionTokens?: number; idempotencyKey: string; reason?: string }) => {
      const remote = host.creditContext();
      return remote.backend.reserveCredits(remote.token, remote.tenantId, input);
    },
    settleCredits: async (input: { reservationKey: string; amount: number; model?: string; promptTokens?: number; completionTokens?: number; newApiRequestId?: string; reason?: string }) => {
      const remote = host.creditContext();
      return remote.backend.settleCredits(remote.token, remote.tenantId, input);
    },
    releaseCredits: async (reservationKey: string) => {
      const remote = host.creditContext();
      return remote.backend.releaseCredits(remote.token, remote.tenantId, reservationKey);
    },
    expireCredits: async (subject?: string) => {
      const remote = host.creditContext();
      host.assertCreditPermission("write");
      return remote.backend.expireCredits(remote.token, remote.tenantId, subject);
    },
    listBillingPlans: async (): Promise<CasdoorBillingPlan[]> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.listBillingPlans(remote.token, remote.tenantId);
    },
    getBillingSubscription: async (): Promise<CasdoorBillingSubscription | null> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.getBillingSubscription(remote.token, remote.tenantId);
    },
    upsertBillingPlan: async (input: CasdoorBillingPlanInput): Promise<CasdoorBillingPlan> => {
      const remote = host.creditContext();
      host.assertBillingCatalogPermission();
      const id = typeof input.id === "string" ? input.id.trim() : "";
      if (!id) throw new Error("Billing plan ID cannot be empty");
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (!name) throw new Error("Billing plan name cannot be empty");
      return remote.backend.upsertBillingPlan(remote.token, remote.tenantId, { ...input, id, name });
    },
    listBillingOrders: async (limit = 100, subject?: string): Promise<CasdoorBillingOrder[]> => {
      const remote = host.creditContext();
      host.assertCreditPermission("read");
      return remote.backend.listBillingOrders(remote.token, remote.tenantId, subject, limit);
    },
    createBillingOrder: async (input: CasdoorBillingOrderInput): Promise<CasdoorBillingOrder> => {
      const remote = host.creditContext();
      host.assertCreditPermission("write");
      const planId = typeof input.planId === "string" ? input.planId.trim() : "";
      if (!planId) throw new Error("Billing plan ID cannot be empty");
      return remote.backend.createBillingOrder(remote.token, remote.tenantId, { ...input, planId });
    },
    refundBillingOrder: async (orderNo: string): Promise<CasdoorBillingOrder> => {
      const remote = host.creditContext();
      host.assertCreditPermission("write");
      if (!orderNo || !orderNo.trim()) throw new Error("Order number cannot be empty");
      return remote.backend.refundBillingOrder(remote.token, remote.tenantId, orderNo.trim());
    },
    expireBillingOrder: async (orderNo: string): Promise<CasdoorBillingOrder> => {
      const remote = host.creditContext();
      host.assertCreditPermission("write");
      if (!orderNo || !orderNo.trim()) throw new Error("Order number cannot be empty");
      return remote.backend.expireBillingOrder(remote.token, remote.tenantId, orderNo.trim());
    },
  };
}
