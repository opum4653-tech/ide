/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  NewapiClient,
  NewapiConfig,
  NewapiTokenUsageLog,
  NewapiSession,
} from "./newapiClient";
import {
  NewapiClient as NewapiClientClass,
  newapiSessionFromCasdoorClaim,
  type NewapiEnvSource,
  type NewapiQuotaBalance,
} from "./newapiClient";
import {
  NewapiTokenMeter,
  compareMeterToUsageLogs,
  type UsageLogDriftEntry,
} from "./newapiTokenMeter";

export interface BillingGatewayClient {

  importReconciliation(
    tenantId: string,
    payload: BillingReconciliationPayload,
    headers: Record<string, string>,
  ): Promise<BillingReconciliationImportResult>;
}

export interface BillingCoordinatorConfig {
   
  client: NewapiClient;
   
  meter?: NewapiTokenMeter;
   
  gatewayClient?: BillingGatewayClient;
   
  defaultReconciliationWindowMs?: number;
   
  maxReconciliationWindowMs?: number;
}

export interface BillingReconciliationPayload {
   
  startTime: string;
   
  endTime: string;
   
  tokenId: string | number;
   
  drift: UsageLogDriftEntry[];
   
  dryRun: boolean;
   
  source: "newapi-meter" | "newapi-server" | "merged";
   
  totalUsdDelta: number;
   
  totalQuotaDelta: number;
   
  notes?: string;
}

export interface BillingReconciliationImportResult {
  accepted: boolean;
  reportId: string;
  message?: string;
}

export interface SyncReconciliationReport {
  payload: BillingReconciliationPayload;
  imported: boolean;
  importResult?: BillingReconciliationImportResult;
   
  importError?: string;
}

export interface BootstrapClientInput {
   
  casdoorClaim?: Record<string, unknown> | null;
   
  env?: NewapiEnvSource;
   
  baseUrl?: string;
   
  apiKey?: string;
   
  userId?: string;
   
  gatewayClient?: BillingGatewayClient;
   
  meter?: NewapiTokenMeter;
   
  fetchImpl?: NewapiConfig["fetchImpl"];
}

export class BillingCoordinator {
  private constructor(
    private readonly config: BillingCoordinatorConfig,
  ) {}

  static bootstrapClient(input: BootstrapClientInput = {}): BillingCoordinator {
    const { client, error } = resolveClient(input);
    if (error || !client) {
      throw new Error(`无法引导 BillingCoordinator: ${error}`);
    }
    return new BillingCoordinator({
      client,
      meter: input.meter,
      gatewayClient: input.gatewayClient,
    });
  }

  static fromConfig(config: BillingCoordinatorConfig): BillingCoordinator {
    return new BillingCoordinator(config);
  }

  withSession(session: NewapiSession): BillingCoordinator {
    return new BillingCoordinator({
      ...this.config,
      client: this.config.client.withApiKey(session.apiKey).withUserId(session.userId) as NewapiClient,
    });
  }

  withClient(client: NewapiClient): BillingCoordinator {
    return new BillingCoordinator({ ...this.config, client });
  }

  withMeter(meter: NewapiTokenMeter): BillingCoordinator {
    return new BillingCoordinator({ ...this.config, meter });
  }

  withGatewayClient(gatewayClient: BillingGatewayClient): BillingCoordinator {
    return new BillingCoordinator({ ...this.config, gatewayClient });
  }

  get client(): NewapiClient {
    return this.config.client;
  }

  get meter(): NewapiTokenMeter | undefined {
    return this.config.meter;
  }

  get gatewayClient(): BillingGatewayClient | undefined {
    return this.config.gatewayClient;
  }

  async fetchUsageLogs(opts: {
    tokenId: string | number;
    startTime: number;
    endTime: number;
    pageSize?: number;
  }): Promise<NewapiTokenUsageLog[]> {
    return this.config.client.listTokenUsage(opts.tokenId, {
      startTime: opts.startTime,
      endTime: opts.endTime,
      pageSize: opts.pageSize,
    });
  }

  async fetchUsageSummary(opts: {
    tokenId: string | number;
    startTime: number;
    endTime: number;
  }) {
    return this.config.client.getUsageSummary(opts.tokenId, { startTime: opts.startTime, endTime: opts.endTime });
  }

  async getRemainingBalance(): Promise<NewapiQuotaBalance> {
    return this.config.client.getQuotaBalance();
  }

  async getRemainingBudget(): Promise<{ quota: number; usd: number; currency?: string }> {
    const balance = await this.getRemainingBalance();
    return {
      quota: balance.remainQuota,
      usd: balance.usdEquivalent ?? balance.remainQuota / 500_000,
      currency: balance.currency,
    };
  }

  async syncReconciliation(opts: {
    tenantId: string;
    tokenId: string | number;
    startTime?: number;
    endTime?: number;
    dryRun?: boolean;
    source?: BillingReconciliationPayload["source"];
    notes?: string;
  }): Promise<SyncReconciliationReport> {
    const endTime = opts.endTime ?? Date.now();
    const startTime = opts.startTime ?? (endTime - this.windowMs());
    this.assertWindow(startTime, endTime);

    const logs = await this.fetchUsageLogs({ tokenId: opts.tokenId, startTime, endTime });
    const drift = this.config.meter
      ? compareMeterToUsageLogs(this.config.meter, logs, { sinceMs: startTime, untilMs: endTime })
      : logsToServerOnlyDrift(logs);

    const totalUsdDelta = drift.reduce((acc, item) => acc + (item.totalDelta / 1000) * 0.005, 0);
    const totalQuotaDelta = Math.round(totalUsdDelta * 500_000);

    const payload: BillingReconciliationPayload = {
      startTime: new Date(startTime).toISOString(),
      endTime: new Date(endTime).toISOString(),
      tokenId: opts.tokenId,
      drift,
      dryRun: opts.dryRun ?? true,
      source: opts.source ?? (this.config.meter ? "merged" : "newapi-server"),
      totalUsdDelta,
      totalQuotaDelta,
      ...(opts.notes ? { notes: opts.notes } : {}),
    };

    if (payload.dryRun || !this.config.gatewayClient) {
      return { payload, imported: false };
    }

    try {
      const importResult = await this.config.gatewayClient.importReconciliation(
        opts.tenantId,
        payload,
        {
          "x-ninide-source": payload.source,
          "x-ninide-dry-run": "false",
        },
      );
      return { payload, imported: importResult.accepted, importResult };
    } catch (err) {
      return {
        payload,
        imported: false,
        importError: (err as Error)?.message ?? String(err),
      };
    }
  }

  async ingestUsageLogs(opts: {
    tenantId: string;
    tokenId: string | number;
    startTime: number;
    endTime: number;
    usage: NewapiTokenUsageLog[];
    dryRun?: boolean;
    notes?: string;
  }): Promise<SyncReconciliationReport> {
    this.assertWindow(opts.startTime, opts.endTime);
    const drift = this.config.meter
      ? compareMeterToUsageLogs(this.config.meter, opts.usage, { sinceMs: opts.startTime, untilMs: opts.endTime })
      : logsToServerOnlyDrift(opts.usage);

    const totalUsdDelta = drift.reduce((acc, item) => acc + (item.totalDelta / 1000) * 0.005, 0);
    const totalQuotaDelta = Math.round(totalUsdDelta * 500_000);

    const payload: BillingReconciliationPayload = {
      startTime: new Date(opts.startTime).toISOString(),
      endTime: new Date(opts.endTime).toISOString(),
      tokenId: opts.tokenId,
      drift,
      dryRun: opts.dryRun ?? true,
      source: this.config.meter ? "merged" : "newapi-server",
      totalUsdDelta,
      totalQuotaDelta,
      ...(opts.notes ? { notes: opts.notes } : {}),
    };

    if (payload.dryRun || !this.config.gatewayClient) {
      return { payload, imported: false };
    }

    try {
      const importResult = await this.config.gatewayClient.importReconciliation(
        opts.tenantId,
        payload,
        {
          "x-ninide-source": payload.source,
          "x-ninide-dry-run": "false",
        },
      );
      return { payload, imported: importResult.accepted, importResult };
    } catch (err) {
      return {
        payload,
        imported: false,
        importError: (err as Error)?.message ?? String(err),
      };
    }
  }

  private windowMs(): number {
    return this.config.defaultReconciliationWindowMs ?? 24 * 60 * 60 * 1000;
  }

  private assertWindow(start: number, end: number): void {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      throw new Error("对账窗口无效：endTime 必须大于 startTime");
    }
    const max = this.config.maxReconciliationWindowMs ?? 7 * 24 * 60 * 60 * 1000;
    if (end - start > max) {
      throw new Error(`对账窗口超过 ${Math.round(max / 86_400_000)} 天上限`);
    }
  }
}

function resolveClient(input: BootstrapClientInput): { client: NewapiClient; error?: undefined } | { client?: undefined; error: string } {
  const baseUrl = input.baseUrl?.trim() || input.env?.NINIDE_NEWAPI_BASE_URL?.trim() || "";
  if (!baseUrl) {
    return { error: "缺少 baseUrl（可通过 env NINIDE_NEWAPI_BASE_URL 或显式 baseUrl 注入）" };
  }
  const apiKey = input.apiKey?.trim()
    || (typeof input.casdoorClaim?.newapi_api_key === "string" ? input.casdoorClaim.newapi_api_key.trim() : "")
    || input.env?.NINIDE_NEWAPI_API_KEY?.trim()
    || "";
  const userId = input.userId?.trim()
    || (typeof input.casdoorClaim?.newapi_user_id === "string" ? input.casdoorClaim.newapi_user_id.trim() : "")
    || (typeof input.casdoorClaim?.sub === "string" ? input.casdoorClaim.sub.trim() : "")
    || input.env?.NINIDE_NEWAPI_USER_ID?.trim()
    || "";
  const enabledRaw = input.env?.NINIDE_NEWAPI_ENABLED?.trim().toLowerCase();
  const enabled = enabledRaw !== "false" && enabledRaw !== "0" && enabledRaw !== "no" && enabledRaw !== "off";
  const timeoutRaw = input.env?.NINIDE_NEWAPI_TIMEOUT_MS?.trim();
  const timeoutMs = timeoutRaw && /^\d+$/.test(timeoutRaw) ? Math.max(1000, Math.min(600_000, Number(timeoutRaw))) : 60_000;

  const session = input.casdoorClaim ? newapiSessionFromCasdoorClaim(input.casdoorClaim as Parameters<typeof newapiSessionFromCasdoorClaim>[0]) : null;
  const base: NewapiConfig = {
    baseUrl,
    apiKey: apiKey || session?.apiKey,
    userId: userId || session?.userId,
    timeoutMs,
    enabled,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  };
  return { client: NewapiClientClass.unauthenticated(baseUrl, base) };
}

function logsToServerOnlyDrift(logs: NewapiTokenUsageLog[]): UsageLogDriftEntry[] {
  const byModel: Record<string, { prompt: number; completion: number; total: number }> = {};
  for (const log of logs) {
    const model = String(log.model ?? "unknown");
    const prompt = Number(log.promptTokens) || 0;
    const completion = Number(log.completionTokens) || 0;
    const total = Number(log.totalTokens) || prompt + completion;
    if (!byModel[model]) byModel[model] = { prompt: 0, completion: 0, total: 0 };
    const bucket = byModel[model]!;
    bucket.prompt += prompt;
    bucket.completion += completion;
    bucket.total += total;
  }
  return Object.entries(byModel).map(([model, bucket]) => ({
    model,
    meterPrompt: 0,
    meterCompletion: 0,
    meterTotal: 0,
    serverPrompt: bucket.prompt,
    serverCompletion: bucket.completion,
    serverTotal: bucket.total,
    promptDelta: -bucket.prompt,
    completionDelta: -bucket.completion,
    totalDelta: -bucket.total,
  }));
}
