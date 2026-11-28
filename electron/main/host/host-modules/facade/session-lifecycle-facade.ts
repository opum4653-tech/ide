 







import type { AgentHostState } from "../_state-shape";
import {
  newSession as newSessionImpl,
  ensureNewSession as ensureNewSessionImpl,
} from "../session-swap";
import {
  reportActivePluginTransaction as reportActivePluginTransactionImpl,
  listActivePluginTransactions as listActivePluginTransactionsImpl,
} from "../plugin-state";

export function buildSessionLifecycleFacade(_state: AgentHostState) {
  return {
    newSession: (
      cwd: string,
      modelId?: string,
      options?: { traceId?: string; sessionId?: string },
    ) => newSessionImpl(cwd, modelId, options),
    ensureNewSession: (
      cwd: string,
      modelId?: string,
      options?: { traceId?: string },
    ) => ensureNewSessionImpl(cwd, modelId, options),
     
    reportActivePluginTransaction: (
      transactionId: string,
      surface: string,
      details?: Record<string, unknown>,
    ) => reportActivePluginTransactionImpl(transactionId, surface, details),
    listActivePluginTransactions: () => listActivePluginTransactionsImpl(),
  };
}
