/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MutableRefObject } from "react";
import type { SessionUpdate } from "@app/shared-types";
import { inferErrorCode as inferErrorCodeSafe } from "@app/ui-contract/pi-client";
import {
  isSessionTurnCancelled,
  useSessionStore,
  type ToolCallView,
} from "@app/ui-state/session-store";

export function acceptTextShape(
  shapeRef: { current: string | null },
  partType: string,
): boolean {
  if (shapeRef.current === null) {
    shapeRef.current = partType;
  }
  return true;
}

export interface StreamBatchContext {
  streamDebug: boolean;
  textShapeRef: MutableRefObject<string | null>;
  thoughtShapeRef: MutableRefObject<string | null>;
  resetStreamingWatchdog: () => void;
  completedTurnSeqBySessionRef?: MutableRefObject<Map<string, number>>;
}

function applyBackgroundUpdate(
  store: ReturnType<typeof useSessionStore.getState>,
  sid: string,
  u: SessionUpdate & { __sessionId?: string },
): void {
  const bgType = (u as { type?: string }).type;
  if (bgType === "agent_message_chunk") {
    const content = (u as { content?: Array<{ type?: string; text?: string; content?: string }> }).content ?? [];
    for (const part of content) {
      if (part.type === "text_start") {
        store.completeBackgroundThoughts(sid);
      }
      if (part.type === "text_end" || part.type === "message_end") {
        store.completeBackgroundThoughts(sid);
        const bgSlice = store.sessionSlices[sid];
        if (typeof part.content === "string" && part.content && (bgSlice?.streaming || bgSlice?.streamingMessageId)) {
          store.reconcileBackgroundText(sid, part.content);
        }
      }
      if ((part.type === "text_delta" || part.type === "text") && part.text) {
        store.applyBackgroundDelta(sid, part.text, "text");
      }
    }
  } else if (bgType === "agent_thought_chunk") {
    const content = (u as { content?: Array<{ type?: string; text?: string }> }).content ?? [];
    for (const part of content) {
      if (part.type === "thinking_end") {
        store.completeBackgroundThoughts(sid);
      }
      if ((part.type === "thinking_delta" || part.type === "text") && part.text) {
        store.applyBackgroundDelta(sid, part.text, "thought");
      }
    }
  } else if (bgType === "tool_call" || bgType === "tool_call_update") {
    const tc = u as unknown as ToolCallView;
    if (tc.toolCallId) {
      store.applyBackgroundToolCall(sid, tc);
    }
  } else if (bgType === "usage_update") {
    const usage = u as {
      usage?: { promptTokens?: number; completionTokens?: number };
      promptTokens?: number;
      completionTokens?: number;
      inputTokens?: number;
      outputTokens?: number;
      errorMessage?: string;
    };
    if (usage.errorMessage) {
      const raw = usage.errorMessage;
      const code = inferErrorCodeSafe(raw);
      store.abandonBackgroundStreaming(
        sid,
        `usage-error: ${raw}`,
        { message: raw, ...(code ? { code } : {}) },
      );
      return;
    }
    store.applyBackgroundUsage(sid, {
      inputTokens: usage.inputTokens ?? usage.promptTokens ?? usage.usage?.promptTokens,
      outputTokens: usage.outputTokens ?? usage.completionTokens ?? usage.usage?.completionTokens,
    });
  } else if (bgType === "plan_proposal") {
    const propUpdate = u as { proposal?: unknown };
    if (propUpdate?.proposal && typeof propUpdate.proposal === "object") {
      const prop = propUpdate.proposal as import("@app/ui-state/session-store").PlanProposal;
      store.setPlanProposal(prop.sessionId || sid, prop);
    }
  } else if (bgType === "focus_update") {
    const focusUpdate = u as { sessionId?: string; focus?: string };
    if (typeof focusUpdate.focus === "string" && focusUpdate.focus.trim()) {
      store.setLiveFocus(focusUpdate.sessionId || sid, focusUpdate.focus);
    }
  }
}

export function applyStreamBatch(
  batch: readonly (SessionUpdate & { __sessionId?: string })[],
  ctx: StreamBatchContext,
): void {
  const { streamDebug, textShapeRef, thoughtShapeRef, resetStreamingWatchdog, completedTurnSeqBySessionRef } = ctx;
  for (const u of batch) {
    try {
      const store = useSessionStore.getState();
      const sid = (u as { __sessionId?: string }).__sessionId ?? store.sessionId;
      const updateSessionSeq = (u as { sessionSequence?: unknown }).sessionSequence;
      if (sid && typeof updateSessionSeq === "number" && completedTurnSeqBySessionRef) {
        const completedSeq = completedTurnSeqBySessionRef.current.get(sid);
        if (completedSeq !== undefined) {
          if (updateSessionSeq <= completedSeq) continue;
          completedTurnSeqBySessionRef.current.delete(sid);
        }
      }
      if (sid && isSessionTurnCancelled(sid)) continue;
      if (sid && sid !== store.sessionId) {
        applyBackgroundUpdate(store, sid, u);
        continue;
      }
      if (streamDebug) {
        console.log("[App] APPLY update:", {
          type: (u as { type?: string }).type,
          storeSessionId: store.sessionId,
          streamingMessageId: store.streamingMessageId,
        });
      }
      const t = (u as { type?: string }).type;
      switch (t) {
        case "agent_message_chunk": {
          const content = (u as { content?: Array<{ type?: string; text?: string; id?: string; contentIndex?: number; content?: string }> }).content ?? [];
          for (const part of content) {
            const partType = part.type;
            if (partType === "text_start") {
              textShapeRef.current = null;
              store.completeStreamingThoughts();
              store.applyPhaseEvent({ type: "text_delta" });
            }
            if (partType === "text_end" || partType === "message_end") {
              if (partType === "message_end") store.completeStreamingThoughts();
              if (typeof part.content === "string" && part.content && (store.streaming || store.streamingMessageId)) {
                resetStreamingWatchdog();
                store.applyPhaseEvent({ type: "text_delta" });
                store.reconcileStreamingText(part.content);
              }
              textShapeRef.current = null;
            }
            if ((partType === "text_delta" || partType === "text") && part.text) {
              if (!store.streamingMessageId) store.beginStreamingMessage();
              resetStreamingWatchdog();
              store.applyPhaseEvent({ type: "text_delta" });
              if (partType === "text" && textShapeRef.current === "text_delta") {
                store.reconcileStreamingText(part.text);
              } else {
                acceptTextShape(textShapeRef, partType);
                store.appendStreamingDelta(part.text);
              }
            }
          }
          break;
        }
        case "agent_thought_chunk": {
          const content = (u as { content?: Array<{ type?: string; text?: string; id?: string; contentIndex?: number; deferred?: boolean }> }).content ?? [];
          for (const part of content) {
            const partType = part.type;
            if (partType === "thinking_start") {
              thoughtShapeRef.current = null;
              store.applyPhaseEvent({ type: "thought_delta" });
            }
            if (partType === "thinking_end") {
              thoughtShapeRef.current = null;
              store.completeStreamingThoughts();
            }
            if ((partType === "thinking_delta" || partType === "text") && part.text && acceptTextShape(thoughtShapeRef, partType)) {
              if (!store.streamingMessageId) store.beginStreamingMessage();
              resetStreamingWatchdog();
              store.applyPhaseEvent({ type: "thought_delta" });
              store.appendStreamingDelta(part.text, "thought");
            }
          }
          break;
        }
        case "usage_update": {
          resetStreamingWatchdog();
          const usagePayload = u as {
            usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
            errorMessage?: string;
            reason?: string;
          };
          if (usagePayload.errorMessage) {
            const raw = usagePayload.errorMessage;
            const code = inferErrorCodeSafe(raw);
            useSessionStore.getState().abandonStreamingMessage(
              `usage-error: ${raw}`,
              { message: raw, ...(code ? { code } : {}) },
            );
          }
          break;
        }
        case "tool_call": {
          const tc = u as unknown as {
            toolCallId: string;
            title: string;
            kind: string;
            status: "in_progress" | "completed" | "failed";
            content: unknown;
            rawInput: unknown;
            startedAt?: number;
            completedAt?: number;
            durationMs?: number;
          };
          resetStreamingWatchdog();
          store.completeStreamingThoughts();
          store.applyPhaseEvent({ type: "tool_start", toolCallId: tc.toolCallId, toolName: tc.kind || tc.title });
          const startedAt = typeof tc.startedAt === "number" ? tc.startedAt : Date.now();
          if (!useSessionStore.getState().streamingMessageId) {
            store.beginStreamingMessage();
          }
          const targetId = useSessionStore.getState().streamingMessageId;
          if (!targetId) break;

          useSessionStore.setState((s) => {
            let loc = s.toolCallIndex.get(tc.toolCallId);
            if (!loc) {
              for (let mi = s.messages.length - 1; mi >= 0; mi--) {
                const pi = s.messages[mi].parts.findIndex(
                  (p) => p.kind === "tool_call" && p.toolCall.toolCallId === tc.toolCallId,
                );
                if (pi !== -1) {
                  loc = { messageIdx: mi, partIdx: pi };
                  break;
                }
              }
            }
            if (loc && s.messages[loc.messageIdx]?.parts[loc.partIdx]?.kind === "tool_call") {
              const existingMsg = s.messages[loc.messageIdx];
              const existingPart = existingMsg.parts[loc.partIdx] as Extract<typeof existingMsg.parts[number], { kind: "tool_call" }>;
              const prevTc = existingPart.toolCall;
              const nextContent =
                Array.isArray(tc.content) && tc.content.length > 0
                  ? (tc.content as never)
                  : prevTc.content;
              const hasNewRawInput =
                tc.rawInput !== undefined &&
                tc.rawInput !== null &&
                !(typeof tc.rawInput === "object" && !Array.isArray(tc.rawInput) && Object.keys(tc.rawInput as Record<string, unknown>).length === 0);
              const newParts = [...existingMsg.parts];
              newParts[loc.partIdx] = {
                kind: "tool_call",
                toolCall: {
                  ...prevTc,
                  title: tc.title || prevTc.title,
                  kind: tc.kind || prevTc.kind,
                  status: prevTc.status !== "in_progress" ? prevTc.status : (tc.status || prevTc.status),
                  ...(typeof tc.startedAt === "number" && (prevTc.status === "in_progress" || prevTc.startedAt === undefined)
                    ? { startedAt: tc.startedAt }
                    : {}),
                  ...(typeof tc.completedAt === "number" ? { completedAt: tc.completedAt } : {}),
                  ...(typeof tc.durationMs === "number" ? { durationMs: tc.durationMs } : {}),
                  content: nextContent,
                  ...(hasNewRawInput ? { rawInput: tc.rawInput } : {}),
                },
              };
              const newMessages = [...s.messages];
              newMessages[loc.messageIdx] = { ...existingMsg, parts: newParts };
              const newToolCallIndex = new Map(s.toolCallIndex);
              newToolCallIndex.set(tc.toolCallId, loc);
              return { messages: newMessages, toolCallIndex: newToolCallIndex };
            }
            const messageIdx = s.messages.findIndex((m) => m.id === targetId);
            if (messageIdx === -1) return s;
            const msg = s.messages[messageIdx];
            const partIdx = msg.parts.length;
            const toolCallPart = {
              kind: "tool_call" as const,
              toolCall: {
                toolCallId: tc.toolCallId,
                title: tc.title,
                kind: tc.kind,
                status: tc.status,
                startedAt,
                ...(typeof tc.completedAt === "number" ? { completedAt: tc.completedAt } : {}),
                ...(typeof tc.durationMs === "number" ? { durationMs: tc.durationMs } : {}),
                content: Array.isArray(tc.content) ? (tc.content as never) : [],
                ...(tc.rawInput != null ? { rawInput: tc.rawInput } : {}),
              },
            };
            const newMessages = [...s.messages];
            newMessages[messageIdx] = { ...msg, parts: [...msg.parts, toolCallPart] };
            const newToolCallIndex = new Map(s.toolCallIndex);
            newToolCallIndex.set(tc.toolCallId, { messageIdx, partIdx });
            return { messages: newMessages, toolCallIndex: newToolCallIndex };
          });
          break;
        }
        case "tool_call_update": {
          resetStreamingWatchdog();
          const upd = u as {
            toolCallId: string;
            update?: Record<string, unknown>;
            status?: "in_progress" | "completed" | "failed";
            content?: unknown;
            startedAt?: number;
            completedAt?: number;
            durationMs?: number;
          };
          const { toolCallId, status, content } = upd;
          if (status === "completed" || status === "failed") {
            store.applyPhaseEvent({ type: "tool_end", toolCallId, status });
            store.bumpArtifacts();
            store.bumpTasks();
          }
          const partial = Boolean(upd.update?.partial);
          const partialResult = upd.update?.partialResult;
          const rawInputUpdate = upd.update?.rawInput;

          useSessionStore.setState((s) => {
            const loc = s.toolCallIndex.get(toolCallId);
            if (!loc) return s;
            const { messageIdx, partIdx } = loc;
            const msg = s.messages[messageIdx];
            if (!msg) return s;
            const part = msg.parts[partIdx];
            if (!part || part.kind !== "tool_call") return s;
            const toolCall = part.toolCall as typeof part.toolCall & { partial?: boolean; partialResult?: unknown };
            const reachedTerminal =
              (status === "completed" || status === "failed") &&
              toolCall.completedAt === undefined;
            const hasRawInput =
              rawInputUpdate !== undefined &&
              rawInputUpdate !== null &&
              !(typeof rawInputUpdate === "object" && !Array.isArray(rawInputUpdate) && Object.keys(rawInputUpdate as Record<string, unknown>).length === 0);
            const newParts = [...msg.parts];
            const actionSummaryUpdate = typeof upd.update?.actionSummary === "string" ? upd.update.actionSummary : undefined;
            const securityRiskUpdate =
              upd.update?.securityRisk === "low" || upd.update?.securityRisk === "medium" || upd.update?.securityRisk === "high"
                ? upd.update.securityRisk
                : undefined;
            const securityReasonUpdate = typeof upd.update?.securityReason === "string" ? upd.update.securityReason : undefined;
            const mergedRawInput =
              hasRawInput
                ? rawInputUpdate
                : toolCall.rawInput;
            const enrichedRawInput =
              actionSummaryUpdate || securityRiskUpdate || securityReasonUpdate
                ? {
                    ...((mergedRawInput && typeof mergedRawInput === "object" && !Array.isArray(mergedRawInput)
                      ? mergedRawInput
                      : {}) as Record<string, unknown>),
                    ...(actionSummaryUpdate ? { actionSummary: actionSummaryUpdate } : {}),
                    ...(securityRiskUpdate ? { securityRisk: securityRiskUpdate } : {}),
                    ...(securityReasonUpdate ? { securityReason: securityReasonUpdate } : {}),
                  }
                : mergedRawInput;
            const startedAtUpdate =
              typeof upd.startedAt === "number"
                ? upd.startedAt
                : typeof upd.update?.startedAt === "number"
                  ? upd.update.startedAt
                  : undefined;
            const completedAtUpdate =
              typeof upd.completedAt === "number"
                ? upd.completedAt
                : typeof upd.update?.completedAt === "number"
                  ? upd.update.completedAt
                  : undefined;
            const durationMsUpdate =
              typeof upd.durationMs === "number"
                ? upd.durationMs
                : typeof upd.update?.durationMs === "number"
                  ? upd.update.durationMs
                  : undefined;
            newParts[partIdx] = {
              kind: "tool_call",
              toolCall: {
                ...toolCall,
                ...(status ? { status } : {}),
                ...(startedAtUpdate !== undefined ? { startedAt: startedAtUpdate } : {}),
                ...(enrichedRawInput !== undefined ? { rawInput: enrichedRawInput } : {}),
                ...(reachedTerminal
                  ? { completedAt: completedAtUpdate ?? Date.now(), partial: false }
                  : completedAtUpdate !== undefined
                    ? { completedAt: completedAtUpdate }
                    : {}),
                ...(durationMsUpdate !== undefined ? { durationMs: durationMsUpdate } : {}),
                ...(Array.isArray(content) ? { content: content as never } : {}),
                ...(partial ? { partial: true, partialResult } : {}),
              },
            };
            const newMessages = [...s.messages];
            newMessages[messageIdx] = { ...msg, parts: newParts };
            return { messages: newMessages };
          });
          break;
        }
        case "plan": {
          const planUpdate = u as { plan?: unknown };
          const nextPlan = (planUpdate?.plan ?? null) as never;
          store.setPlan(nextPlan);
          if (nextPlan && (nextPlan as { entries?: unknown[] }).entries && (nextPlan as { entries: unknown[] }).entries.length > 0 && !store.planMode) {
            store.setPlanMode(true);
          }
          break;
        }
        case "plan_proposal": {
          const propUpdate = u as { proposal?: unknown };
          if (propUpdate?.proposal && typeof propUpdate.proposal === "object") {
            const prop = propUpdate.proposal as import("@app/ui-state/session-store").PlanProposal;
            const targetSid = prop.sessionId || sid || store.sessionId || "";
            if (targetSid) {
              store.setPlanProposal(targetSid, prop);
            }
          }
          break;
        }
        case "critic_result": {
          const criticUpdate = u as {
            sessionId?: string;
            verdict?: import("@app/platform-agent/common").CriticGateVerdict;
          };
          if (criticUpdate?.verdict && typeof criticUpdate.verdict === "object") {
            const targetSid = criticUpdate.sessionId || sid || store.sessionId || "";
            store.attachCriticVerdict(targetSid, criticUpdate.verdict);
          }
          break;
        }
        case "focus_update": {
          const focusUpdate = u as { sessionId?: string; focus?: string };
          if (typeof focusUpdate.focus === "string" && focusUpdate.focus.trim()) {
            const targetSid = focusUpdate.sessionId || sid || store.sessionId || "";
            store.setLiveFocus(targetSid, focusUpdate.focus);
          }
          break;
        }
        case "compaction_notice": {
          const compact = u as {
            sessionId?: string;
            tokensBefore?: number;
            tokensAfter?: number;
            reason?: string;
          };
          const targetSid = compact.sessionId || sid || store.sessionId || "";
          store.attachCompactionNotice(targetSid, {
            ...(typeof compact.tokensBefore === "number" ? { tokensBefore: compact.tokensBefore } : {}),
            ...(typeof compact.tokensAfter === "number" ? { tokensAfter: compact.tokensAfter } : {}),
            ...(typeof compact.reason === "string" ? { reason: compact.reason } : {}),
          });
          break;
        }
      }
    } catch (err) {
      if (streamDebug) {
        console.warn("[App] coalescer update failed:", {
          type: (u as { type?: string }).type,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
}
