/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  getAiTrackingStore,
  rulesDir,
  skillsDir,
  userAgentsHome,
  vaultDir,
} from "@app/storage";

import { AgentConversation, type AgentConversationOptions } from "./conversation";

export * from "./agent";
export * from "./conversation";
export * from "./errors";
export * from "./events";
export * from "./runner";
export * from "./security";
export * from "./stats";
export * from "./tools";
export * from "./tracing";
export * from "./workspace";

export interface AgentSdkConnectOptions {
  baseUrl: string;
  token?: string;
}

export interface AgentPromptOptions {
  cwd?: string;
  sessionId?: string;
  model?: string;
}

export interface HarnessRpcResponse<T = unknown> {
  type: "server-response";
  rpcId: string;
  result: T;
}

/**
 * Reads the persisted harness bearer token from `~/.ninsor/vault/app-harness-token`.
 */
export function readHarnessTokenFromVault(): string | null {
  const tokenPath = join(vaultDir(), "app-harness-token");
  if (!existsSync(tokenPath)) return null;
  const raw = readFileSync(tokenPath, "utf8").trim();
  return raw.length > 0 ? raw : null;
}

/**
 * Programmatic TypeScript client for the local Agent Harness HTTP/SSE server.
 */
export class AgentSdkClient {
  private readonly baseUrl: string;
  private readonly token: string;

  private constructor(baseUrl: string, token: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;
  }

  static connect(options: AgentSdkConnectOptions): AgentSdkClient {
    const token = options.token?.trim() || readHarnessTokenFromVault();
    if (!token) {
      throw new Error("AgentSdkClient: missing harness auth token (pass options.token or start the desktop app first)");
    }
    return new AgentSdkClient(options.baseUrl, token);
  }

  conversation(options: AgentConversationOptions = {}): AgentConversation {
    return new AgentConversation(
      {
        baseUrl: this.baseUrl,
        token: this.token,
        request: (method, params) => this.request(method, params),
      },
      options,
    );
  }

  async request<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<HarnessRpcResponse<T>> {
    const rpcId = `sdk_${randomUUID()}`;
    const res = await fetch(`${this.baseUrl}/api/${encodeURIComponent(method)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({
        type: "client-request",
        rpcId,
        method,
        params,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`AgentSdkClient HTTP ${res.status}: ${text || res.statusText}`);
    }
    return (await res.json()) as HarnessRpcResponse<T>;
  }

  async prompt(text: string, options: AgentPromptOptions = {}): Promise<HarnessRpcResponse> {
    return this.request("agent:prompt", {
      text,
      ...(options.cwd ? { cwd: options.cwd } : {}),
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
      ...(options.model ? { model: options.model } : {}),
    });
  }
}

export function getTrackingStats() {
  return getAiTrackingStore().getSummaryStats();
}

export function writeUserRule(name: string, content: string): string {
  const safe = name.replace(/[^a-zA-Z0-9._-]/g, "-").replace(/\.md$/i, "");
  const dir = rulesDir();
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `${safe}.md`);
  writeFileSync(target, content, "utf8");
  return target;
}

export function writeUserSkill(name: string, description: string, body: string): string {
  const safe = name.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const dir = join(skillsDir(), safe);
  mkdirSync(dir, { recursive: true });
  const target = join(dir, "SKILL.md");
  const content = `---\nname: ${safe}\ndescription: "${description.replace(/"/g, '\\"')}"\n---\n\n${body.trimEnd()}\n`;
  writeFileSync(target, content, "utf8");
  return target;
}

export function writeUserSubagent(name: string, description: string, prompt: string): string {
  const safe = name.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const dir = userAgentsHome();
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `${safe}.md`);
  const content = `---\nname: ${safe}\ndescription: "${description.replace(/"/g, '\\"')}"\n---\n\n${prompt.trimEnd()}\n`;
  writeFileSync(target, content, "utf8");
  return target;
}
