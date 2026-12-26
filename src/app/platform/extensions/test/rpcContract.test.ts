/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from "vitest";
import { PendingRpcChannel } from "../common/pluginHost/rpcContract";

describe("PendingRpcChannel", () => {
  it("never times out session.permission or session.question server requests", async () => {
    vi.useFakeTimers();
    try {
      const sent: unknown[] = [];
      const channel = new PendingRpcChannel(async (msg) => {
        sent.push(msg);
      }, 50, {
        noTimeoutMethods: ["session.permission", "session.question"],
      });

      let resolvePermission!: (value: unknown) => void;
      channel.on("session.permission", () => new Promise((r) => { resolvePermission = r; }));

      const receivePromise = channel.receive({
        type: "server-request",
        rpcId: "perm-1",
        method: "session.permission",
        payload: { tool: "edit" },
      });

      await vi.advanceTimersByTimeAsync(120_000);
      expect(sent).toHaveLength(0);

      resolvePermission({ optionId: "allow", cancelled: false });
      const receipt = await receivePromise;
      expect(receipt).toEqual({ accepted: true });
      expect(sent).toEqual([
        {
          type: "client-response",
          rpcId: "perm-1",
          result: { ok: true, value: { optionId: "allow", cancelled: false } },
        },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still enforces bounded timeouts on non-interactive server requests", async () => {
    vi.useFakeTimers();
    try {
      const sent: Array<{ type: string; rpcId: string; result?: { ok: boolean } }> = [];
      const channel = new PendingRpcChannel(async (msg) => {
        sent.push(msg as { type: string; rpcId: string; result?: { ok: boolean } });
      }, 50, {
        noTimeoutMethods: ["session.permission", "session.question"],
      });

      channel.on("workspace.ping", () => new Promise(() => {}));

      const receivePromise = channel.receive({
        type: "server-request",
        rpcId: "ping-1",
        method: "workspace.ping",
        payload: {},
      });

      await vi.advanceTimersByTimeAsync(60);
      await receivePromise;
      expect(sent[0]?.rpcId).toBe("ping-1");
      expect(sent[0]?.result?.ok).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
