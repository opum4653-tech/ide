/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { countTextTokens } from "../../../../../src/app/code/electronMain/host/context/tokenCount";
import { casdoorAuth } from "../../../../../src/app/code/electronMain/casdoor/casdoorAuth";
import { casdoorResources } from "../../../../../src/app/code/electronMain/casdoor/casdoorResources";
import {
  createWorkerCasdoorAuthAdapter,
  createWorkerCasdoorResourcesAdapter,
  getWorkerMainBridge,
} from "../../../../../src/app/code/electronMain/agentSlot/workerBridge";
import { getAgentRuntimeConfig } from "./agentRuntimeConfig";

function resolveBillingAuth() {
  const bridge = getWorkerMainBridge();
  return bridge ? createWorkerCasdoorAuthAdapter(bridge) : casdoorAuth;
}

function resolveBillingResources(): typeof casdoorResources {
  const bridge = getWorkerMainBridge();
  return bridge ? (createWorkerCasdoorResourcesAdapter(bridge) as unknown as typeof casdoorResources) : casdoorResources;
}

export const LOCAL_ONLY_PROVIDERS = new Set(["ollama", "lmstudio", "vllm", "llama.cpp", "llamacpp", "local"]);

const SERVER_PROVIDER_PREFIX = "app-server";

export interface SessionTokenTotals {
  input: number;
  output: number;
  total: number;
}

export interface EnterpriseTurnReservation {
  reservationKey: string;
  modelId?: string;
  providerId?: string;
  beforeTokens: SessionTokenTotals;
  reserved: boolean;
  enterpriseSignedIn: boolean;
  finalized?: boolean;
}

export function extractMcpServerName(toolName: string): string | null {
  if (toolName.startsWith("mcp__")) {
    const rest = toolName.slice("mcp__".length);
    const sep = rest.indexOf("__");
    const server = (sep > 0 ? rest.slice(0, sep) : rest).trim();
    return server || null;
  }
  if (toolName.startsWith("mcp_")) {
    const rest = toolName.slice("mcp_".length);
    const sep = rest.indexOf("_");
    const server = (sep > 0 ? rest.slice(0, sep) : rest).trim();
    return server || null;
  }
  const colonIdx = toolName.indexOf(":");
  if (colonIdx > 0) {
    const server = toolName.slice(0, colonIdx).trim();
    return server || null;
  }
  return null;
}

export function isEnterpriseSignedIn(): boolean {
  const status = resolveBillingAuth().status();
  return Boolean(
    status.config.configured &&
      status.status === "signed_in" &&
      status.tenantContext.activeTenantId,
  );
}

export function isMeteredGatewayProvider(providerId?: string): boolean {
  const normalized = (providerId ?? "").trim();
  if (!normalized) return false;
  return (
    normalized === SERVER_PROVIDER_PREFIX ||
    normalized.startsWith(`${SERVER_PROVIDER_PREFIX}/`) ||
    normalized.startsWith("new_api")
  );
}

export function isEnterpriseCreditMeteringEnabled(providerId?: string): boolean {
  const hasGateway = Boolean(process.env.APP_CASDOOR_RESOURCE_API_URL?.trim());
  if (!hasGateway || !isEnterpriseSignedIn()) return false;
  return isMeteredGatewayProvider(providerId);
}

export function readSessionTokenTotals(session: unknown): SessionTokenTotals {
  try {
    const stats = (
      session as {
        getSessionStats?: () => {
          tokens?: { input?: number; output?: number; total?: number };
        };
      } | null
    )?.getSessionStats?.();
    const input = Number(stats?.tokens?.input ?? 0);
    const output = Number(stats?.tokens?.output ?? 0);
    const total = Number(stats?.tokens?.total ?? input + output);
    return {
      input: Number.isFinite(input) && input > 0 ? input : 0,
      output: Number.isFinite(output) && output > 0 ? output : 0,
      total: Number.isFinite(total) && total > 0 ? total : 0,
    };
  } catch {
    return { input: 0, output: 0, total: 0 };
  }
}

export function formatQualifiedModelId(providerId?: string, modelId?: string): string | undefined {
  const cleanModel = modelId?.trim();
  if (!cleanModel) return undefined;
  const cleanProvider = providerId?.trim();
  if (!cleanProvider || cleanModel.startsWith(`${cleanProvider}/`)) return cleanModel;
  return `${cleanProvider}/${cleanModel}`;
}

export async function enforceEnterpriseModelPolicy(qualifiedModelId?: string): Promise<void> {
  const target = qualifiedModelId?.trim();
  if (!target) return;
  if (getAgentRuntimeConfig().localOnlyMode) {
    const slashIdx = target.indexOf("/");
    const provider = (slashIdx > 0 ? target.slice(0, slashIdx) : target).toLowerCase();
    if (!LOCAL_ONLY_PROVIDERS.has(provider)) {
      throw new Error(
        `Workspace Privacy Lock (localOnlyMode) is enabled: cloud provider '${provider}' is blocked. Select a local model (Ollama/LM Studio/vLLM) or disable Privacy Lock.`,
      );
    }
  }
  const resources = resolveBillingResources();
  await resources.assertRuntimePolicy("model", target);
  await resources.assertAiModelCapability(target);
}

export async function enforceEnterprisePromptPolicy(qualifiedModelId?: string): Promise<void> {
  await resolveBillingResources().assertRuntimePolicy("prompt");
  await enforceEnterpriseModelPolicy(qualifiedModelId);
}

export async function enforceEnterpriseMcpPolicy(toolName: string): Promise<void> {
  const serverName = extractMcpServerName(toolName);
  await resolveBillingResources().assertRuntimePolicy("mcp", serverName ?? toolName);
}

export async function beginEnterpriseTurn(input: {
  traceId: string;
  providerId?: string;
  modelId?: string;
  promptText: string;
  beforeTokens: SessionTokenTotals;
}): Promise<EnterpriseTurnReservation> {
  const qualified = formatQualifiedModelId(input.providerId, input.modelId);
  await enforceEnterprisePromptPolicy(qualified);

  const enterpriseSignedIn = isEnterpriseSignedIn();
  const shouldReserve = isEnterpriseCreditMeteringEnabled(input.providerId);
  if (shouldReserve) {
    const estimatedPromptTokens = Math.max(1, countTextTokens(input.promptText));
    await resolveBillingResources().reserveCredits({
      ...(input.modelId ? { model: input.modelId } : {}),
      promptTokens: estimatedPromptTokens,
      completionTokens: 0,
      idempotencyKey: input.traceId,
      reason: "agent-prompt",
    });
  }

  return {
    reservationKey: input.traceId,
    modelId: input.modelId,
    providerId: input.providerId,
    beforeTokens: input.beforeTokens,
    reserved: shouldReserve,
    enterpriseSignedIn,
  };
}

export async function finishEnterpriseTurn(
  reservation: EnterpriseTurnReservation | null,
  outcome: { succeeded: boolean; afterTokens: SessionTokenTotals },
): Promise<void> {
  if (!reservation || reservation.finalized) return;
  reservation.finalized = true;

  const promptTokens = Math.max(0, outcome.afterTokens.input - reservation.beforeTokens.input);
  const completionTokens = Math.max(0, outcome.afterTokens.output - reservation.beforeTokens.output);
  const totalDelta = Math.max(
    promptTokens + completionTokens,
    Math.max(0, outcome.afterTokens.total - reservation.beforeTokens.total),
  );

  const resources = resolveBillingResources();
  if (reservation.reserved) {
    if (outcome.succeeded || totalDelta > 0) {
      try {
        await resources.settleCredits({
          reservationKey: reservation.reservationKey,
          amount: Math.max(1, totalDelta),
          ...(reservation.modelId ? { model: reservation.modelId } : {}),
          promptTokens,
          completionTokens,
          reason: outcome.succeeded ? "agent-prompt-settled" : "agent-prompt-partial",
        });
      } catch (err) {
        if (outcome.succeeded) throw err;
        console.warn("[billing-policy] failed to settle partial enterprise credits", err);
      }
    } else {
      try {
        await resources.releaseCredits(reservation.reservationKey);
      } catch (err) {
        console.warn("[billing-policy] failed to release reserved enterprise credits", err);
      }
    }
  }

  if (reservation.enterpriseSignedIn && totalDelta > 0) {
    await resources.recordRuntimeUsage(totalDelta).catch((err: unknown) => {
      console.warn("[billing-policy] failed to record enterprise runtime token usage", err);
    });
  }
}
