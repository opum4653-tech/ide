/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Notification, shell } from "electron";
import type { AppNotifyChannel } from "../../../platform/agent/node/extensions/extensionResources";

export type MainNotificationMessage = {
  title: string;
  body?: string;
  level?: "info" | "warn" | "error";
  sessionId?: string;
};

function payloadFor(channel: AppNotifyChannel, message: MainNotificationMessage): unknown {
  const level = message.level ?? "info";
  if (channel.kind === "slack-webhook") {
    const levelLabel = level === "error" ? "ERROR" : level === "warn" ? "WARNING" : "INFO";
    return {
      text: `[${levelLabel}] ${message.title}`,
      blocks: [{ type: "section", text: { type: "mrkdwn", text: `*[${levelLabel}] ${message.title}*${message.body ? `\n${message.body}` : ""}` } }],
    };
  }
  if (channel.kind === "discord-webhook") {
    return {
      content: message.title,
      embeds: [{ title: message.title, description: message.body ?? "", color: level === "error" ? 0xdc2626 : level === "warn" ? 0xd97706 : 0x0ea5e9 }],
    };
  }
  if (channel.kind === "email") {
    const address = channel.endpoint ?? "";
    const params = new URLSearchParams({ subject: message.title });
    if (message.body) params.set("body", message.body);
    return `mailto:${address}?${params.toString()}`;
  }
  return { title: message.title, body: message.body ?? "", level, ts: Date.now(), sessionId: message.sessionId };
}

async function send(channel: AppNotifyChannel, message: MainNotificationMessage): Promise<boolean> {
  const payload = payloadFor(channel, message);
  if (channel.kind === "desktop") {
    if (!Notification.isSupported()) return false;
    new Notification({ title: message.title, body: message.body ?? "" }).show();
    return true;
  }
  if (channel.kind === "email") {
    await shell.openExternal(String(payload));
    return true;
  }
  if (!channel.endpoint) return false;
  const endpoint = new URL(channel.endpoint);
  if (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") {
    throw new Error("notification endpoint must use http or https");
  }
  const host = endpoint.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const checkHost = host.match(/^::ffff:(.+)$/i)?.[1] ?? host;
  if (
    checkHost === "localhost" ||
    checkHost.endsWith(".localhost") ||
    checkHost === "metadata.google.internal" ||
    checkHost === "::1" ||
    checkHost === "0.0.0.0" ||
    /^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(checkHost) ||
    /^fe80:/i.test(checkHost) ||
    /^f[cd]/i.test(checkHost)
  ) {
    throw new Error("notification endpoint must not target private or loopback addresses");
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  return response.ok;
}

export async function dispatchMainNotifications(
  channels: AppNotifyChannel[],
  message: MainNotificationMessage,
): Promise<Array<{ id: string; ok: boolean }>> {
  const results: Array<{ id: string; ok: boolean }> = [];
  for (const channel of channels.filter((entry) => entry.enabled)) {
    try {
      results.push({ id: channel.id, ok: await send(channel, message) });
    } catch {
      results.push({ id: channel.id, ok: false });
    }
  }
  return results;
}
