/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lookup } from "node:dns/promises";
import { wrapIpcHandler } from "./wrap";
import { BUILTIN_PROVIDER_METAS, readModelsConfig, readProviderMetaMap } from "../../../platform/agent/node/providers";
import { getAgentRuntimeConfig } from "../../../platform/agent/node/agent/agentRuntimeConfig";

export interface RequiredDomainEntry {
  domain: string;
  label: string;
  url: string;
}

export interface NetworkDiagnosticCheck {
  id: string;
  label: string;
  target: string;
  ok: boolean;
  dnsResolved: boolean;
  resolvedAddress?: string;
  latencyMs: number;
  httpStatus?: number;
  error?: string;
}

export async function getRequiredDomains(): Promise<RequiredDomainEntry[]> {
  const seen = new Set<string>();
  const out: RequiredDomainEntry[] = [];
  const pushUrl = (label: string, rawUrl?: string) => {
    if (!rawUrl || !rawUrl.trim()) return;
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
      if (seen.has(parsed.host)) return;
      seen.add(parsed.host);
      out.push({ domain: parsed.host, label, url: `${parsed.protocol}//${parsed.host}` });
    } catch {
      // ignore invalid URLs
    }
  };

  pushUrl("OpenAI API", "https://api.openai.com");
  pushUrl("Anthropic API", "https://api.anthropic.com");
  pushUrl("Google Gemini API", "https://generativelanguage.googleapis.com");

  const metaMap = await readProviderMetaMap();
  const modelsCfg = await readModelsConfig();
  for (const [id, meta] of Object.entries(metaMap)) {
    if (meta.enabled === false) continue;
    pushUrl(meta.label || id, meta.customBaseUrl);
  }
  for (const [id, rawCfg] of Object.entries(modelsCfg.providers ?? {})) {
    const cfg = rawCfg as { baseUrl?: string; name?: string };
    pushUrl(cfg.name || id, cfg.baseUrl);
  }
  for (const preset of BUILTIN_PROVIDER_METAS) {
    if (preset.category === "local") continue;
    pushUrl(preset.label, preset.baseUrl);
  }

  pushUrl("App Server Catalog", process.env.APP_SERVER_MODELS_URL);
  pushUrl("GitHub Origin", "https://api.github.com");

  return out;
}

async function probeTarget(id: string, label: string, url: string): Promise<NetworkDiagnosticCheck> {
  const started = Date.now();
  let hostname = url;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return {
      id,
      label,
      target: url,
      ok: false,
      dnsResolved: false,
      latencyMs: 0,
      error: "Invalid URL",
    };
  }

  let resolvedAddress: string | undefined;
  try {
    const dnsResult = await lookup(hostname);
    resolvedAddress = dnsResult.address;
  } catch (error) {
    return {
      id,
      label,
      target: url,
      ok: false,
      dnsResolved: false,
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (
    /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(resolvedAddress) ||
    resolvedAddress === "::1" ||
    /^fe80:/i.test(resolvedAddress) ||
    /^f[cd]/i.test(resolvedAddress)
  ) {
    return {
      id,
      label,
      target: url,
      ok: false,
      dnsResolved: true,
      resolvedAddress,
      latencyMs: Date.now() - started,
      error: "Blocked private or loopback target address in network diagnostics",
    };
  }

  try {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
    });
    return {
      id,
      label,
      target: url,
      ok: response.status < 500,
      dnsResolved: true,
      resolvedAddress,
      latencyMs: Date.now() - started,
      httpStatus: response.status,
    };
  } catch (error) {
    return {
      id,
      label,
      target: url,
      ok: false,
      dnsResolved: true,
      resolvedAddress,
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function registerNetworkIpc(): void {
  wrapIpcHandler("net:required-domains", async () => getRequiredDomains());

  wrapIpcHandler("net:run-diagnostics", async () => {
    const runtimeCfg = getAgentRuntimeConfig();
    const domains = await getRequiredDomains();
    const targets = domains.slice(0, 8);
    const checks = await Promise.all(targets.map((d) => probeTarget(d.domain, d.label, d.url)));
    let proxyStatus: NetworkDiagnosticCheck | undefined;
    if (runtimeCfg.proxyUrl.trim()) {
      proxyStatus = await probeTarget("proxy", "Configured HTTP Proxy", runtimeCfg.proxyUrl.trim());
    }
    return {
      checkedAt: new Date().toISOString(),
      httpMode: runtimeCfg.httpMode,
      proxyUrl: runtimeCfg.proxyUrl,
      proxyStatus,
      checks,
    };
  });
}
