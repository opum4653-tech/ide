/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const NEWAPI_PROVIDER_ID = "newapi" as const;

export interface NewapiProviderDefaults {
   
  defaultBaseUrl: string;
   
  defaultAuthScheme: "bearer";
   
  defaultApiBackend: "chat_completions" | "responses";
   
  defaultContextWindow: number;
   
  setupHint: string;
   
  displayName: string;
}

export const NEWAPI_PROVIDER_DEFAULTS: NewapiProviderDefaults = {
  defaultBaseUrl: "http://124.221.146.145:3000/v1",
  defaultAuthScheme: "bearer",
  defaultApiBackend: "chat_completions",
  defaultContextWindow: 128_000,
  setupHint:
    "NewAPI 是 OpenAI 兼容的模型聚合网关。填入 baseUrl（去掉 /v1 后会自动补 /v1），" +
    "以及 NewAPI 控制台 /api/token 创建的 sk-xxx。模型列表可在「模型」页一键拉取。",
  displayName: "NewAPI（自托管模型聚合网关）",
};

export interface NewapiModelEntry {
  id: string;
  object?: string;
  created?: number;
  owned_by?: string;
}

export interface NewapiModelsResponse {
  object?: string;
  data: NewapiModelEntry[];
}

export function normalizeNewapiBaseUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (!trimmed) throw new Error("NewAPI baseUrl 不能为空");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`NewAPI baseUrl 不是合法 URL: ${input}`);
  }
  if (!/^https?:$/.test(url.protocol)) {
    throw new Error("NewAPI baseUrl 必须以 http:// 或 https:// 开头");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("NewAPI baseUrl 不允许携带 userinfo / query / fragment");
  }
  const path = url.pathname.replace(/\/+$/, "");
  if (path === "" || path === "/") return `${url.protocol}//${url.host}/v1`;
  if (path === "/v1") return `${url.protocol}//${url.host}/v1`;
   
  return `${url.protocol}//${url.host}${path}/v1`;
}

export function isValidNewapiKey(key: string): boolean {
  return typeof key === "string" && key.trim().length >= 6;
}

export function newapiModelToEntry(
  model: NewapiModelEntry,
  providerId: string,
  contextWindow?: number,
): {
  modelId: string;
  providerId: string;
  name?: string;
  contextWindow?: number;
} {
  return {
    modelId: model.id,
    providerId,
    name: model.id,
    contextWindow: contextWindow ?? NEWAPI_PROVIDER_DEFAULTS.defaultContextWindow,
  };
}

export async function fetchNewapiModels(
  baseUrl: string,
  apiKey: string,
  options: { fetchImpl?: typeof fetch; abortSignalFactory?: (ms: number) => AbortSignal; timeoutMs?: number } = {},
): Promise<NewapiModelEntry[]> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const abortFactory = options.abortSignalFactory ?? ((ms: number) => AbortSignal.timeout(ms));
  const url = `${normalizeNewapiBaseUrl(baseUrl)}/models`;
  const response = await fetchImpl(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
    signal: options.timeoutMs ? abortFactory(options.timeoutMs) : undefined,
  });
  if (!response.ok) {
    throw new Error(`NewAPI /v1/models 返回 ${response.status} ${response.statusText}`);
  }
  const body = (await response.json()) as NewapiModelsResponse;
  if (!body || !Array.isArray(body.data)) {
    throw new Error("NewAPI /v1/models 响应缺少 data 数组");
  }
  return body.data.filter((m) => typeof m?.id === "string" && m.id.length > 0);
}

export function newapiProviderDefaultsForUi(): {
  providerKind: "newapi";
  label: string;
  baseUrl: string;
  apiKey: string;
  authScheme: "bearer";
  apiBackend: "chat_completions" | "responses";
  contextWindow: number;
} {
  return {
    providerKind: "newapi",
    label: NEWAPI_PROVIDER_DEFAULTS.displayName,
    baseUrl: NEWAPI_PROVIDER_DEFAULTS.defaultBaseUrl,
    apiKey: "",
    authScheme: "bearer",
    apiBackend: NEWAPI_PROVIDER_DEFAULTS.defaultApiBackend,
    contextWindow: NEWAPI_PROVIDER_DEFAULTS.defaultContextWindow,
  };
}
