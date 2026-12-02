/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ProviderHeaders } from "@earendil-works/pi-ai";

export interface EnterpriseBillingContextInput {
  provider?: string;
  sessionId?: string;
  agentId?: string;
  walletId?: string;
}

function clean(value: string | undefined, maxLength: number): string | undefined {
  const normalized = value?.trim().replace(/[\r\n\t]/g, "").slice(0, maxLength);
  return normalized || undefined;
}

export function buildEnterpriseBillingHeaders(
  input: EnterpriseBillingContextInput,
  headers: ProviderHeaders = {},
): ProviderHeaders {
  if (!input.provider || !(input.provider === "new_api" || input.provider.startsWith("new_api-"))) return headers;
  const next = { ...headers };
  const agentId = clean(input.agentId, 120) ?? "ninide-desktop";
  const sessionId = clean(input.sessionId, 200);
  const walletId = clean(input.walletId, 120);
  next["x-ninide-agent"] = agentId;
  if (sessionId) next["x-ninide-session"] = sessionId;
  if (walletId) next["x-ninide-wallet"] = walletId;
  return next;
}
