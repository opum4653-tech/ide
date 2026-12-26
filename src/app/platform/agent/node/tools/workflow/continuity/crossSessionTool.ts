/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getBrainStorage } from "../../../brain/runtimeStore";
import { SignalLane } from "../../../brain/signals/signalLane";
import { registerGuardedTool } from "../../common/toolSafety";

export function registerCrossSessionTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "sendMessage",
    label: "Send Session Message",
    description:
      "Send a message to another Ninsor session. The message is enqueued as a brain signal on the target " +
      "session's thread and is delivered on that session's next turn. Use it for cross-session coordination.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        targetSessionId: { type: "string", description: "Target session id (thread id)" },
        message: { type: "string", description: "Message text to deliver" },
      },
      required: ["targetSessionId", "message"],
    },
    execute: async (_id, params) => {
      const targetSessionId = String(params.targetSessionId ?? "").trim();
      const message = String(params.message ?? "");
      if (!targetSessionId) throw new Error("targetSessionId is required");
      if (!message.trim()) throw new Error("message is required");
      const bundle = await getBrainStorage();
      const lane = new SignalLane(bundle.signals);
      const res = await lane.sendSignal({
        threadId: targetSessionId,
        category: "user",
        transient: true,
        contents: message,
      });
      return {
        content: [{ type: "text", text: `Message ${res.deduped ? "deduped" : "queued"} for session ${targetSessionId}.` }],
        details: { ok: true, deduped: res.deduped, targetSessionId },
      };
    },
  });
}