/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/processors/processors/`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { formatWorkingMemoryBlock } from "../../context/sessionTracker";
import { beginTraceSpan, resolveTraceContext } from "../observability/trace";
import { formatSignalForContext } from "../signals/signalLane";
import type { BrainProcessor, ProcessInputStepArgs, ProcessOutputStepArgs } from "./processorTypes";

export function createSignalDrainProcessor(): BrainProcessor {
  return {
    id: "brain-signal-drain",
    name: "Brain Signal Drain",
    async processInputStep(args: ProcessInputStepArgs) {
      if (!args.signalLane) return undefined;
      // Explicit signal-drain timing (SQLite read for this run) at basic level.
      const span = beginTraceSpan(
        "brain.signal.drain",
        resolveTraceContext(args.sessionId, { runId: args.runId }),
      );
      const pending = await args.signalLane.drainPendingForRun(args.threadId, args.runId);
      span.end({ count: pending.length });
      if (pending.length === 0) return undefined;

      const blocks = pending.map(formatSignalForContext).join("\n\n");
      const signalMessage: AgentMessage = {
        role: "user",
        content: blocks,
        timestamp: Date.now(),
      };
      return {
        messages: [...args.messages, signalMessage],
      };
    },
  };
}

export function createWorkingMemorySignalProcessor(): BrainProcessor {
  return {
    id: "brain-working-memory-signal",
    name: "Working Memory State Signal",
    async processInputStep(args: ProcessInputStepArgs) {
      if (!args.signalLane) return undefined;
      const block = formatWorkingMemoryBlock(args.cwd);
      if (!block) return undefined;
      const cacheKey = createHash("sha1").update(block).digest("hex").slice(0, 12);
      const res = await args.signalLane.sendStateSignal({
        threadId: args.threadId,
        stateId: "working-memory",
        cacheKey,
        mode: "snapshot",
        contents: block,
      });
      if (res.deduped) return undefined;
      return undefined;
    },
  };
}

export function createTrailingAssistantGuardProcessor(): BrainProcessor {
  return {
    id: "brain-trailing-assistant-guard",
    name: "Trailing Assistant Guard",
    processOutputStep(args: ProcessOutputStepArgs) {
      const msg = args.assistantMessage as {
        role?: unknown;
        stopReason?: unknown;
        content?: unknown;
      };
      if (msg?.role !== "assistant") return;
      if (msg.stopReason === "error" || msg.stopReason === "aborted" || msg.stopReason === "toolUse") return;

      const parts = Array.isArray(msg.content) ? msg.content : [];
      const hasUsefulContent = parts.some((part) => {
        if (!part || typeof part !== "object") return false;
        const p = part as { type?: unknown; text?: unknown; thinking?: unknown };
        if (p.type === "toolCall") return true;
        if (p.type === "text" && typeof p.text === "string" && p.text.trim().length > 0) return true;
        if (p.type === "thinking" && typeof p.thinking === "string" && p.thinking.trim().length > 0) return true;
        return false;
      });

      if (!hasUsefulContent && args.toolResultCount === 0) {
        args.abort(
          "Assistant returned an empty response with no tool calls or text. Retry and provide a complete response or tool action.",
          { retry: true, metadata: { emptyStep: args.stepIndex } },
        );
      }
    },
  };
}
