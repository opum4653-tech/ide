/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  ApiBackend,
  AuthScheme,
  ModelCompatSpec,
  ModelCostSpec,
  ModelInputModality,
  ProviderKind,
} from "@ninide/ui-contract/pi-client";

export interface PresetModelSpec {
  id: string;
  name?: string;
  contextWindow?: number;
  maxTokens?: number;
  reasoning?: boolean;
  input?: ModelInputModality[];
  cost?: ModelCostSpec;
  compat?: ModelCompatSpec;
}

export interface ProviderPreset {
  label: string;
  baseUrl?: string;
  apiBackend?: ApiBackend;
  authScheme?: AuthScheme;
  models: string[];
  modelSpecs?: PresetModelSpec[];
  placeholderKey: string;
  helpUrl: string;
}

export const PROVIDER_PRESETS: Record<ProviderKind, ProviderPreset> = {
  anthropic: {
    label: "Anthropic Claude",
    baseUrl: "https://api.anthropic.com/v1",
    apiBackend: "messages",
    authScheme: "x_api_key",
    models: ["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-4-5"],
    placeholderKey: "sk-ant-...",
    helpUrl: "console.anthropic.com",
  },
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["gpt-4o", "gpt-4o-mini", "o3-mini"],
    placeholderKey: "sk-...",
    helpUrl: "platform.openai.com",
  },
  pi: {
    label: "Pi (OpenAI-compatible)",
    baseUrl: "",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["pi-4", "pi-4-fast", "pi-3"],
    placeholderKey: "provider-api-key",
    helpUrl: "Pi provider documentation",
  },
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["deepseek-chat", "deepseek-reasoner"],
    placeholderKey: "sk-...",
    helpUrl: "platform.deepseek.com",
  },
  qwen: {
    label: "Qwen (DashScope)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["qwen-max", "qwen-plus", "qwen-turbo"],
    placeholderKey: "sk-...",
    helpUrl: "dashscope.console.aliyun.com",
  },
  minimax: {
    label: "MiniMax (Anthropic-compatible)",
    baseUrl: "https://api.minimaxi.com/anthropic",
    apiBackend: "messages",
    authScheme: "x_api_key",
    models: ["MiniMax-M3"],
    placeholderKey: "sk-...",
    helpUrl: "platform.minimaxi.com",
  },
  minimax_openai: {
    label: "MiniMax (OpenAI Chat-Completions)",
    baseUrl: "https://api.minimaxi.com/v1",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["MiniMax-M3"],
    placeholderKey: "sk-...",
    helpUrl: "platform.minimaxi.com",
  },
  orcarouter: {
    label: "Orcarouter.ai (OpenAI Gateway)",
    baseUrl: "https://api.orcarouter.ai/v1",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["orcarouter/auto", "orcarouter/cheapest", "orcarouter/balanced", "orcarouter/quality"],
    placeholderKey: "sk-orca-...",
    helpUrl: "orcarouter.ai",
  },
  sandbase: {
    label: "SandBase AI (OpenAI Gateway)",
    baseUrl: "https://api.sandbase.ai/v1",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: [
      "deepseek/deepseek-v4.1-flash:free",
      "deepseek/deepseek-v4.1-flash",
      "deepseek/deepseek-v4.1-flash-economy",
      "deepseek/deepseek-v4-pro",
    ],
    modelSpecs: [
      {
        id: "deepseek/deepseek-v4.1-flash:free",
        name: "DeepSeek V4.1 Flash (free)",
        contextWindow: 1_000_000,
        maxTokens: 384_000,
        reasoning: true,
        input: ["text", "image"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        compat: {
          supportsStore: false,
          supportsDeveloperRole: false,
          supportsReasoningEffort: false,
          maxTokensField: "max_tokens",
        },
      },
    ],
    placeholderKey: "sk-...",
    helpUrl: "https://www.sandbase.ai/models/deepseek/deepseek-v4.1-flash-free",
  },
  new_api: {
    label: "New API (OpenAI Gateway)",
    models: [],
    placeholderKey: "sk-... (New API Token)",
    helpUrl: "docs.newapi.pro",
  },
  minimax_cn: {
    label: "(legacy) MiniMax CN",
    baseUrl: "https://api.minimaxi.com/anthropic",
    apiBackend: "messages",
    authScheme: "x_api_key",
    models: ["MiniMax-M3", "MiniMax-M2.7"],
    placeholderKey: "sk-...",
    helpUrl: "platform.minimaxi.com",
  },
  custom: {
    label: "Custom (OpenAI-compatible)",
    models: [],
    placeholderKey: "your-api-key",
    helpUrl: "(Documentation URL)",
  },
  custom_anthropic: {
    label: "Custom (Anthropic-compatible)",
    apiBackend: "messages",
    authScheme: "x_api_key",
    models: [],
    placeholderKey: "sk-ant-...",
    helpUrl: "(Documentation URL)",
  },
};
