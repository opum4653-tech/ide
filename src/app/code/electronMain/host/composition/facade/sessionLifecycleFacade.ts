/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../../../../../../../packages/agents/main/src/core/stateShape";
import {
  newSession as newSessionImpl,
  ensureNewSession as ensureNewSessionImpl,
} from "../../sessions/sessionSwap";
import {
  reportActivePluginTransaction as reportActivePluginTransactionImpl,
  listActivePluginTransactions as listActivePluginTransactionsImpl,
} from "../../plugins/pluginState";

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
