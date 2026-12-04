/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ProviderOrigin = "server" | "user-byok";

export const SERVER_PROVIDER_ID = "ninide-server";
export const ALLOWED_USER_BYOK_KINDS = ["openai", "anthropic", "deepseek"] as const;
export const MAX_USER_BYOK_PROVIDERS = 2;

export interface ModelGovernancePolicy {
  serverProviderId: string;
  allowedUserByokKinds: readonly string[];
  maxUserByokProviders: number;
  userByokCount: number;
  serverConfigured: boolean;
  serverStatus: "unconfigured" | "synced" | "cached" | "error";
  serverSyncedAt?: string;
  serverError?: string;
}

export function isServerProviderId(id: string): boolean {
  return id === SERVER_PROVIDER_ID || id.startsWith(`${SERVER_PROVIDER_ID}/`);
}

export function inferProviderKind(id: string, explicitKind?: string): string {
  const candidate = (explicitKind ?? "").trim().toLowerCase();
  if (candidate) return candidate;
  const normalizedId = id.trim().toLowerCase();
  if (normalizedId === SERVER_PROVIDER_ID) return SERVER_PROVIDER_ID;

  for (const kind of ALLOWED_USER_BYOK_KINDS) {
    if (
      normalizedId === kind ||
      normalizedId.startsWith(`${kind}_`) ||
      normalizedId.startsWith(`${kind}-`)
    ) {
      return kind;
    }
  }
  return normalizedId || "unknown";
}

export function classifyProviderOrigin(id: string, explicitKind?: string): ProviderOrigin | null {
  if (isServerProviderId(id)) return "server";
  const kind = inferProviderKind(id, explicitKind);
  if ((ALLOWED_USER_BYOK_KINDS as readonly string[]).includes(kind)) {
    return "user-byok";
  }
  return null;
}

export function isProviderVisibleUnderPolicy(id: string, explicitKind?: string): boolean {
  return classifyProviderOrigin(id, explicitKind) !== null;
}

export function countUserByokProviders(
  existingProviders: Record<string, unknown>,
  excludeProviderId?: string,
): number {
  let count = 0;
  for (const [id, rawConfig] of Object.entries(existingProviders)) {
    if (excludeProviderId && id === excludeProviderId) continue;
    const cfg = (rawConfig && typeof rawConfig === "object" ? rawConfig : {}) as {
      providerKind?: string;
    };
    if (classifyProviderOrigin(id, cfg.providerKind) === "user-byok") {
      count += 1;
    }
  }
  return count;
}

export type SaveProviderPolicyResult =
  | { ok: true; origin: ProviderOrigin; kind: string }
  | {
      ok: false;
      code: "SERVER_PROVIDER_READONLY" | "PROVIDER_NOT_ALLOWED" | "BYOK_LIMIT_REACHED";
      message: string;
    };

export function evaluateSaveProviderPolicy(
  draft: { id: string; providerKind?: string },
  existingProviders: Record<string, unknown>,
): SaveProviderPolicyResult {
  if (isServerProviderId(draft.id)) {
    return {
      ok: false,
      code: "SERVER_PROVIDER_READONLY",
      message: "NinIDE server-managed models are synced automatically and cannot be edited manually.",
    };
  }
  const kind = inferProviderKind(draft.id, draft.providerKind);
  const origin = classifyProviderOrigin(draft.id, kind);
  if (!origin) {
    return {
      ok: false,
      code: "PROVIDER_NOT_ALLOWED",
      message: `Provider '${kind}' is not supported. Personal API keys are limited to ${ALLOWED_USER_BYOK_KINDS.join(", ")}.`,
    };
  }
  const isExistingProvider = Object.prototype.hasOwnProperty.call(existingProviders, draft.id);
  if (origin === "user-byok" && !isExistingProvider) {
    const used = countUserByokProviders(existingProviders, draft.id);
    if (used >= MAX_USER_BYOK_PROVIDERS) {
      return {
        ok: false,
        code: "BYOK_LIMIT_REACHED",
        message: `Personal API key limit reached (${used}/${MAX_USER_BYOK_PROVIDERS}). Remove an existing personal provider before adding another.`,
      };
    }
  }
  return { ok: true, origin, kind };
}

export function assertDeleteProviderAllowed(id: string): void {
  if (isServerProviderId(id)) {
    throw new Error("NinIDE server-managed provider cannot be deleted manually.");
  }
}

export function assertModelMutationAllowed(providerId: string): void {
  if (isServerProviderId(providerId)) {
    throw new Error("Models inside the NinIDE server-managed provider cannot be modified manually.");
  }
}
