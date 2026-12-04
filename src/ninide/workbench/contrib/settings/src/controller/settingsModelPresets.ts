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
  ProviderOrigin,
} from "@ninide/ui-contract/pi-client";

export const USER_BYOK_PRESET_KINDS: readonly ProviderKind[] = [
  "openai",
  "anthropic",
  "deepseek",
];

export function classifyPresetOrigin(kind: string): ProviderOrigin {
  if (kind === "ninide-server") return "server";
  return "user-byok";
}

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

export const PROVIDER_PRESETS: Partial<Record<ProviderKind, ProviderPreset>> = {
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
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["deepseek-chat", "deepseek-reasoner"],
    placeholderKey: "sk-...",
    helpUrl: "platform.deepseek.com",
  },
};
