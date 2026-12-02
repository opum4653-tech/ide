/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@ninide/platform/electron-api";

export type NotifyLevel = "info" | "warn" | "error";

export interface NotifyMessage {
   
  title: string;
   
  body?: string;
   
  level?: NotifyLevel;
   
  sessionId?: string;
}

export type ChannelKind =
  | "slack-webhook"
  | "discord-webhook"
  | "generic-webhook"
  | "desktop";

export interface NotifyChannel {
   
  id: string;
   
  label: string;
   
  kind: ChannelKind;
   
  endpoint?: string;
   
  enabled: boolean;
}

export interface NotifyProvider {
  id: string;
   
  buildPayload(msg: NotifyMessage): unknown;
   
  send?(channel: NotifyChannel, payload: unknown): Promise<boolean>;
}

export interface SlackPayload {
  text: string;
  blocks?: Array<{ type: string; text: { type: string; text: string } }>;
}

export function buildSlackPayload(msg: NotifyMessage): SlackPayload {
  const level = msg.level === "error" ? "ERROR" : msg.level === "warn" ? "WARNING" : "INFO";
  return {
    text: `[${level}] ${msg.title}`,
    blocks: [
      {
        type: "section",
        text: { type: "mrkdwn", text: `*[${level}] ${msg.title}*${msg.body ? `\n${msg.body}` : ""}` },
      },
    ],
  };
}

export interface DiscordPayload {
  content: string;
  embeds?: Array<{ title: string; description?: string; color: number }>;
}

export function buildDiscordPayload(msg: NotifyMessage): DiscordPayload {
  const color = msg.level === "error" ? 0xdc2626 : msg.level === "warn" ? 0xd97706 : 0x0ea5e9;
  return {
    content: msg.title,
    embeds: [{ title: msg.title, description: msg.body, color }],
  };
}

export function buildGenericPayload(msg: NotifyMessage): Record<string, unknown> {
  return { title: msg.title, body: msg.body ?? "", level: msg.level ?? "info", ts: Date.now() };
}

export function buildMailtoUrl(channel: NotifyChannel, msg: NotifyMessage): string {
  const addr = channel.endpoint ?? "";
  const params = new URLSearchParams();
  params.set("subject", msg.title);
  if (msg.body) params.set("body", msg.body);
  return `mailto:${addr}?${params.toString()}`;
}

export function buildPayload(channel: NotifyChannel, msg: NotifyMessage): unknown {
  switch (channel.kind) {
    case "slack-webhook":
      return buildSlackPayload(msg);
    case "discord-webhook":
      return buildDiscordPayload(msg);
    case "generic-webhook":
    case "desktop":
    default:
      return buildGenericPayload(msg);
  }
}

interface NotifyRegistry {
  channels: NotifyChannel[];
}

const registry: NotifyRegistry = { channels: [] };

export function registerNotifyChannel(c: NotifyChannel): void {
  if (registry.channels.some((x) => x.id === c.id)) return;
  registry.channels.push(c);
}

export function unregisterNotifyChannel(id: string): boolean {
  const before = registry.channels.length;
  registry.channels = registry.channels.filter((c) => c.id !== id);
  return registry.channels.length < before;
}

export function listNotifyChannels(): NotifyChannel[] {
  return registry.channels.filter((c) => c.enabled);
}

export function listAllNotifyChannels(): NotifyChannel[] {
  return [...registry.channels];
}

export function resetNotifyChannels(): void {
  registry.channels = [];
}

export async function dispatchNotification(
  msg: NotifyMessage,
  deps: { sender?: (channel: NotifyChannel, payload: unknown) => Promise<boolean> } = {},
): Promise<Array<{ id: string; ok: boolean }>> {
  if (typeof window !== "undefined" && "api" in window && !deps.sender) {
    const result = await invoke<Array<{ id: string; ok: boolean }>>("notify:dispatch", { message: msg });
    return Array.isArray(result) ? result : [];
  }
  const sender = deps.sender ?? defaultSender;
  const out: Array<{ id: string; ok: boolean }> = [];
  for (const channel of listNotifyChannels()) {
    const payload = buildPayload(channel, msg);
    try {
      const ok = await sender(channel, payload);
      out.push({ id: channel.id, ok });
    } catch {
      out.push({ id: channel.id, ok: false });
    }
  }
  return out;
}

async function defaultSender(channel: NotifyChannel, payload: unknown): Promise<boolean> {
  if (channel.kind === "desktop") {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      const msg = payload as Record<string, unknown>;
      new Notification(msg.title as string, { body: (msg.body as string) ?? "" });
      return true;
    }
    return false;
  }
   
  if (channel.endpoint && typeof fetch !== "undefined") {
    const res = await fetch(channel.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok;
  }
  return false;
}
