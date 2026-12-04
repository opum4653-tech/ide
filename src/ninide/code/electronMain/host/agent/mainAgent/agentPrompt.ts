/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  ModelRuntime,
  ModelRegistry,
  type AgentSession,
  type AgentSessionEvent,
} from "@earendil-works/pi-coding-agent";

import type { SessionEventRecord } from "../../../session/sessionEventLog";
import type { StoredSessionAttachment } from "../../../session/sessionAttachments";

import type { PiPromptContentPart } from "./core/stateShape";
import type { NinIDEThinkingLevel } from "../../../ipc/validation";
import { generateTraceId } from "@ninide/logging-shared";
import {
  hostReceived as hostReceivedLog,
  hostDispatched as hostDispatchedLog,
  hostFailed as hostFailedLog,
} from "./agentHostLog";
import { writePromptHistory } from "../../pi/piResources";
import { writeIncidentReport } from "../../../diagnostics/incidentWriter";
import { beginDiagnosticSpan, endDiagnosticSpan, recordDiagnostic } from "../../../diagnostics/flightRecorder";
import { type AgentHostState } from "./core/stateShape";
import { createDefaultAgentHostState } from "./core/defaultState";
import { extractPdfTextByPage } from "../context/documents/pdfTextExtractor";
import { extractDocxTextByParagraph } from "../context/documents/docxTextExtractor";
import { DEFAULT_TRUNCATION_OPTIONS, truncateDocumentBlocks } from "../context/documents/documentTruncator";

let state: AgentHostState = createDefaultAgentHostState();

let eventHandlers: Set<EventHandler> = new Set();
let pluginEventHandlers: Set<PluginEventHandler> = new Set();

let emitPluginEvent: (type: string, payload: unknown) => void = () => undefined;
let emitRendererEvent: (channel: string, payload: unknown) => void = () => undefined;
let publicQueueItems: (session: unknown) => readonly unknown[] = () => [];

export function installAgentPrompt(deps: {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  publicQueueItems: (session: unknown) => readonly unknown[];
}): void {
  if (deps.state) state = deps.state;

  for (const h of eventHandlers) deps.state.eventHandlers.add(h);
  for (const h of pluginEventHandlers) deps.state.pluginEventHandlers.add(h);
  eventHandlers = deps.state.eventHandlers;
  pluginEventHandlers = deps.state.pluginEventHandlers;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
  if (deps.emitRendererEvent) emitRendererEvent = deps.emitRendererEvent;
  if (deps.publicQueueItems) publicQueueItems = deps.publicQueueItems;
}

type EventHandler = (event: AgentSessionEvent) => void;
type PluginEventHandler = (event: SessionEventRecord & { eventVersion: 1 }) => void;
type PromptResult = { itemId?: string };

function getSession(sessionId?: string): AgentSession | null {
  if (sessionId && state.resolveSession) {
    return state.resolveSession(sessionId) ?? (state.session?.sessionId === sessionId ? state.session : null);
  }
  return state.session;
}

function onEvent(handler: EventHandler): () => void {
  eventHandlers.add(handler);
  return () => eventHandlers.delete(handler);
}

function onPluginEvent(handler: PluginEventHandler): () => void {
  pluginEventHandlers.add(handler);
  return () => pluginEventHandlers.delete(handler);
}

export async function prompt(
  text: string,
  options?: { traceId?: string; sessionId?: string },
): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = getSession(options?.sessionId);
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:prompt", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("ninide-agent: session not initialized");
    hostFailedLog("agent:prompt", traceId, err);
    throw err;
  }
  await state.extensionsBound;

  const sessionModel = (
    targetSession as unknown as {
      model?: { provider?: string; id?: string; api?: string; baseUrl?: string };
    }
  ).model;
  const fallbackModel = state.model as
    { provider?: string; id?: string; api?: string; baseUrl?: string } | undefined;
  const resolvedModel = sessionModel ?? fallbackModel;
  console.log("[ninide] pi prompt.start", {
    traceId,
    sessionId,
    textLength: text.length,
    provider: resolvedModel?.provider,
    model: resolvedModel?.id,
    api: resolvedModel?.api,
    baseUrl: resolvedModel?.baseUrl,
  });
  emitPluginEvent("session/input", { sessionId: targetSession.sessionId, text });
  await writePromptHistory(text);
  state.setSessionBusy?.(targetSession.sessionId, true);
  const spanId = beginDiagnosticSpan("agent.prompt", { sessionId: targetSession.sessionId });
  try {
    await targetSession.prompt(text);
    endDiagnosticSpan(spanId, { warnThresholdMs: 15_000, category: "agent" });
    console.log("[ninide] pi prompt.dispatched", { traceId, sessionId });
    hostDispatchedLog("agent:prompt", traceId, sessionId);
  } catch (error) {
    endDiagnosticSpan(spanId, { error, category: "agent" });
    recordDiagnostic({
      level: "error",
      category: "agent",
      message: `agent:prompt failed: ${String(error)}`,
      sessionId: targetSession.sessionId,
      stack: error instanceof Error ? error.stack : undefined,
    });
    if (!(error instanceof Error && /aborted/i.test(error.message))) {
      writeIncidentReport({
        kind: "agent.fatalError",
        summary: `Agent prompt failed: ${error instanceof Error ? error.message : String(error)}`,
        category: "agent",
        sessionId: targetSession.sessionId,
        stack: error instanceof Error ? error.stack : undefined,
      });
    }
    console.error("[ninide] pi prompt.failed", { traceId, sessionId, error: String(error) });
    emitPluginEvent("agent/error", {
      sessionId: targetSession.sessionId,
      operation: "prompt",
      error: String(error),
    });
    emitRendererEvent("pi://error", { sessionId: targetSession.sessionId, error: String(error) });
    hostFailedLog("agent:prompt", traceId, error);
    throw error;
  } finally {
    state.setSessionBusy?.(targetSession.sessionId, false);
  }
}

async function promptContent(
  content: readonly PiPromptContentPart[],
  mode: "queue" | "steer" = "queue",
  options?: { sessionId?: string },
): Promise<PromptResult> {
  const targetSession = getSession(options?.sessionId);
  if (!targetSession) throw new Error("ninide-agent: session not initialized");
  await state.extensionsBound;
  const text = content
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("");
  if (!text.trim() && !content.some((part) => part.type === "image" || part.type === "file")) {
    throw new Error("ninide-agent: prompt content must not be empty");
  }

  const TEXT_DOC_MIME = /^(text\/(plain|markdown|csv|html|xml)|application\/(json|xml|yaml))$/i;
  const DOCX_MIME = /^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document$/i;
  const docBlocks: string[] = [];
  for (const part of content) {
    if (part.type !== "file") continue;
    const label = part.name || "document";
    if (part.mediaType.toLowerCase() === "application/pdf") {
      try {
        const pages = await extractPdfTextByPage(new Uint8Array(Buffer.from(part.data, "base64")));
        pages.forEach((pageText, index) => {
          docBlocks.push(
            `\n\n<document name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)} page=${index + 1}>\n${pageText}\n</document>`,
          );
        });
      } catch {
        docBlocks.push(
          `\n\n<document-binary name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)}>\n(PDF text extraction failed; attachment kept in composer)\n</document-binary>`,
        );
      }
    } else if (DOCX_MIME.test(part.mediaType)) {
      try {
        const paragraphs = await extractDocxTextByParagraph(
          new Uint8Array(Buffer.from(part.data, "base64")),
        );
        if (paragraphs.length === 0) {
          docBlocks.push(
            `\n\n<document-binary name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)}>\n(docx has no extractable paragraphs; attachment kept in composer)\n</document-binary>`,
          );
        } else {
          paragraphs.forEach((paragraph) => {
            docBlocks.push(
              `\n\n<document name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)} paragraph=${paragraph.index + 1}>\n${paragraph.text}\n</document>`,
            );
          });
        }
      } catch {
        docBlocks.push(
          `\n\n<document-binary name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)}>\n(docx text extraction failed; attachment kept in composer)\n</document-binary>`,
        );
      }
    } else if (TEXT_DOC_MIME.test(part.mediaType)) {
      let decoded: string;
      try {
        decoded = Buffer.from(part.data, "base64").toString("utf8");
      } catch {
        decoded = "";
      }
      docBlocks.push(
        `\n\n<document name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)}>\n${decoded}\n</document>`,
      );
    } else {

      docBlocks.push(
        `\n\n<document-binary name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)} bytes=${(part.data.length / 4) * 3}>\n(base64 payload omitted in transcript; bytes=${part.data.length})\n</document-binary>`,
      );
    }
  }

  const truncation = truncateDocumentBlocks(docBlocks, DEFAULT_TRUNCATION_OPTIONS);
  if (truncation.truncated) {
    emitPluginEvent("session/input-truncated", {
      sessionId: targetSession.sessionId,
      dropped: truncation.dropped,
      totalChars: truncation.totalChars,
      budget: DEFAULT_TRUNCATION_OPTIONS,
    });
  }
  const effectiveText = text + truncation.blocks.join("");
  const wireContent: Array<
    { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
  > = effectiveText.trim()
    ? [{ type: "text", text: effectiveText }]
    : [];
  for (const part of content) {
    if (part.type === "image") {

      wireContent.push({ type: "image", data: part.data, mimeType: part.mediaType });
    }
  }

  const attachmentRefs: Array<{
    attachmentId: string;
    mediaType: string;
    bytes: number;
    sha256: string;
    name?: string;
  }> = [];
  for (const part of content) {
    if (part.type !== "image") continue;
    const attachment = await state.attachmentStore.save({
      sessionId: targetSession.sessionId,
      mediaType: part.mediaType,
      data: part.data,
      name: part.name,
    });
    attachmentRefs.push(attachment);
  }
  let attachmentIndex = 0;
  const publicContent = content.map((part) => {
    if (part.type === "text") return part;
    if (part.type === "file") {
      return {
        type: "file",
        mediaType: part.mediaType,
        ...(part.name ? { name: part.name } : {}),
      };
    }
    const ref = attachmentRefs[attachmentIndex++];
    return {
      type: "image",
      mediaType: part.mediaType,
      ...(part.name ? { name: part.name } : {}),
      ...(ref ? { attachmentId: ref.attachmentId } : {}),
    };
  });
  emitPluginEvent("session/input", {
    sessionId: targetSession.sessionId,
    content: publicContent,
    mode,
    ...(attachmentRefs.length > 0 ? { attachments: attachmentRefs } : {}),
  });
  if (text.trim()) await writePromptHistory(text);
  state.setSessionBusy?.(targetSession.sessionId, true);
  try {
    void state.queueMirror;
    await targetSession.sendUserMessage(
      wireContent,
      mode === "steer" ? { deliverAs: "steer" } : { deliverAs: "followUp" },
    );
    return {};
  } catch (error) {
    emitPluginEvent("agent/error", {
      sessionId: targetSession.sessionId,
      operation: "prompt",
      error: String(error),
    });
    emitRendererEvent("pi://error", { sessionId: targetSession.sessionId, error: String(error) });
    throw error;
  } finally {
    state.setSessionBusy?.(targetSession.sessionId, false);
  }
}

async function updateSessionQueue(
  sessionId: string,
  _itemId: string,
  action: { kind: "edit" | "remove" | "steer"; content?: readonly PiPromptContentPart[] },
): Promise<{ accepted: true }> {
  const targetSession = getSession(sessionId);
  if (!targetSession || targetSession.sessionId !== sessionId)
    throw Object.assign(new Error(`session not found: ${sessionId}`), {
      code: "session-not-found",
    });
  if (action.kind === "remove") {
    targetSession.clearQueue();
  } else if (action.kind === "steer") {
    const text = (action.content ?? [])
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
    if (text) await targetSession.steer(text);
  } else if (action.kind === "edit") {
    const text = (action.content ?? [])
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
    targetSession.clearQueue();
    if (text) await targetSession.followUp(text);
  }
  const items = publicQueueItems(targetSession);
  if (state.queueMirror)
    state.queueMirror = items.map((value) => {
      const item = value as {
        mode: "queue" | "steer";
        content: Array<
          | { type: "text"; text: string }
          | { type: "image"; mediaType: string; data?: string; name?: string }
        >;
      };
      return {
        mode: item.mode,
        content: item.content.map((part) =>
          part.type === "text"
            ? { type: "text" as const, text: part.text }
            : {
                type: "image" as const,
                mediaType: part.mediaType,
                data: part.data ?? "",
                ...(part.name ? { name: part.name } : {}),
              },
        ),
      };
    });
  emitPluginEvent("session/queue-updated", { sessionId, action: action.kind, items });
  return { accepted: true };
}

async function readSessionAttachment(
  sessionId: string,
  attachmentId: string,
): Promise<StoredSessionAttachment> {
  if (!sessionId.trim() || !attachmentId.trim())
    throw Object.assign(new Error("sessionId and attachmentId are required"), {
      code: "bad-request",
    });
  return state.attachmentStore.read(sessionId, attachmentId);
}

async function steer(
  text: string,
  options?: { traceId?: string; sessionId?: string },
): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = getSession(options?.sessionId);
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:steer", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("ninide-agent: session not initialized");
    hostFailedLog("agent:steer", traceId, err);
    throw err;
  }
  await state.extensionsBound;
  const value = text.trim();
  if (!value) {
    const err = new Error("ninide-agent: steer text must not be empty");
    hostFailedLog("agent:steer", traceId, err);
    throw err;
  }
  emitPluginEvent("session/steer", { sessionId: targetSession.sessionId, text: value });
  try {
    await targetSession.steer(value);
    hostDispatchedLog("agent:steer", traceId, sessionId);
  } catch (error) {
    hostFailedLog("agent:steer", traceId, error);
    throw error;
  }
}

async function followUp(
  text: string,
  options?: { traceId?: string; sessionId?: string },
): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = getSession(options?.sessionId);
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:follow-up", traceId, sessionId);
  if (!targetSession) {
    const err = new Error("ninide-agent: session not initialized");
    hostFailedLog("agent:follow-up", traceId, err);
    throw err;
  }
  await state.extensionsBound;
  const value = text.trim();
  if (!value) {
    const err = new Error("ninide-agent: follow-up text must not be empty");
    hostFailedLog("agent:follow-up", traceId, err);
    throw err;
  }
  emitPluginEvent("session/follow-up", { sessionId: targetSession.sessionId, text: value });
  try {
    await targetSession.followUp(value);
    hostDispatchedLog("agent:follow-up", traceId, sessionId);
  } catch (error) {
    hostFailedLog("agent:follow-up", traceId, error);
    throw error;
  }
}

export async function abort(options?: { traceId?: string; sessionId?: string }): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  const targetSession = getSession(options?.sessionId);
  const sessionId = options?.sessionId ?? targetSession?.sessionId;
  hostReceivedLog("agent:abort", traceId, sessionId);
  emitPluginEvent("agent/abort", { sessionId: targetSession?.sessionId });
  try {
    await targetSession?.abort();
    if (targetSession) state.setSessionBusy?.(targetSession.sessionId, false);
    hostDispatchedLog("agent:abort", traceId, sessionId);
  } catch (error) {
    hostFailedLog("agent:abort", traceId, error);
    throw error;
  }
}

export {
  getSession,
  onEvent,
  onPluginEvent,
  promptContent,
  updateSessionQueue,
  readSessionAttachment,
  steer,
  followUp,
};
