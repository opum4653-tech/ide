/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MutableRefObject, Dispatch, SetStateAction } from "react";
import type { LucideIcon } from "lucide-react";
import { localize } from "@app/nls";

import { pushHistory, type InputHistory } from "@app/contract/inputHistory";
import {
  NATIVE_PI_COMMANDS,
  matchPluginSlashCommand,
  runPluginCommand,
  type PluginCommandPayload,
} from "@app/workbench";
import {
  askSideQuestion,
  ninsorAgentBackgroundDetach,
  ninsorAgentBackgroundList,
  ninsorAgentBackgroundRead,
  ninsorAgentSetPermissionMode,
} from "@app/contract/ninsorAgentClient";
import { useSessionStore } from "@app/state/sessionStore";
import { useSessionSignalStore } from "../../controller/sessionSignalStore";

import type { ImageAttachment } from "./types";

export type SendContentPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: string; data: string; name?: string }
  | { type: "file"; mediaType: string; data: string; name?: string };

export interface SendDeps {
  text: string;
  attachments: string[];
  images: ImageAttachment[];
   
  sceneTag: { label: string; icon: LucideIcon } | null | undefined;

  pluginCommands: readonly PluginCommandPayload[];
  streaming: boolean;
  disabled?: boolean;
  apiReady: boolean;
  onSend: (text: string) => void;
  onSendContent?: (content: SendContentPart[]) => void | Promise<void>;
  onEnqueue?: (text: string, content?: SendContentPart[]) => void;
  onClearSceneTag?: () => void;
  onToast?: (msg: string) => void;

  setAttachments: Dispatch<SetStateAction<string[]>>;
  setImages: Dispatch<SetStateAction<ImageAttachment[]>>;
  setCursorPos: Dispatch<SetStateAction<number>>;
  updateText: (next: string | ((prev: string) => string)) => void;
  histRef: MutableRefObject<InputHistory>;
  histCursorRef: MutableRefObject<number>;
  draftRef: MutableRefObject<string>;
}

function composeMessageBody(
  trimmedText: string,
  attachments: readonly string[],
  sceneTag: { label: string } | null | undefined,
): string {
  let body = trimmedText;
  if (attachments.length > 0) {
    const fileList = attachments.map((p) => `- ${p}`).join("\n");
    body = body
      ? `${body}\n\n${localize("contract.blocks.relatedFiles", "Related files:")}\n${fileList}`
      : `${localize("composer.send.reviewFiles", "Please review the following files:")}\n${fileList}`;
  }
  if (sceneTag) {
    body = body ? `[${sceneTag.label}] ${body}` : `[${sceneTag.label}]`;
  }
  return body;
}

function buildContentParts(textPart: string, inlineAttachments: readonly ImageAttachment[]): SendContentPart[] {
  const content: SendContentPart[] = [{ type: "text", text: textPart }];
  for (const att of inlineAttachments) {
    content.push({
      type: att.kind === "file" ? "file" : "image",
      mediaType: att.mediaType,
      data: att.data,
      ...(att.name ? { name: att.name } : {}),
    });
  }
  return content;
}

export async function send(deps: SendDeps): Promise<void> {
  const t = deps.text.trim();
  if (deps.disabled || !deps.apiReady) return;

  if (t === "/btw" || t.startsWith("/btw ")) {
    const question = t.slice(4).trim();
    if (!question) {
      deps.onToast?.("Enter a question after /btw");
      return;
    }
    const sid = useSessionStore.getState().sessionId || "__global";
    useSessionSignalStore.getState().setBtw(sid, { question, answer: "", loading: true });
    deps.updateText("");
    deps.setCursorPos(0);
    await askSideQuestion(question, sid === "__global" ? undefined : sid)
      .then((res) => {
        useSessionSignalStore.getState().setBtw(sid, {
          question,
          answer: res?.answer || "No answer returned.",
          loading: false,
        });
      })
      .catch((err) => {
        useSessionSignalStore.getState().setBtw(sid, {
          question,
          answer: "",
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    return;
  }

  if (t === "/background" || t.startsWith("/background ")) {
    const clearInput = () => {
      deps.updateText("");
      deps.setCursorPos(0);
    };
    const arg = t.slice("/background".length).trim();
    const sid = useSessionStore.getState().sessionId;
    if (!arg) {
      if (!sid) {
        deps.onToast?.("Open a chat before using /background");
        clearInput();
        return;
      }
      try {
        await ninsorAgentBackgroundDetach(sid);
        deps.onToast?.("Session keeps running in the background. Open it again from Background in the status bar or with /background open <id>.");
      } catch (e) {
        deps.onToast?.(`Background failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      clearInput();
      return;
    }
    try {
      if (arg === "list") {
        const list = await ninsorAgentBackgroundList();
        deps.onToast?.(
          list.length
            ? list.map((item) => `${item.state}${item.unread ? " (new)" : ""}: ${item.title} [${item.sessionId}]`).join("\n")
            : "No background sessions.",
        );
      } else if (arg.startsWith("open ")) {
        const targetId = arg.slice(5).trim();
        const list = await ninsorAgentBackgroundList();
        const found = list.find((item) => item.sessionId === targetId);
        if (!found) {
          deps.onToast?.(`Background session not found: ${targetId}`);
        } else {
          await ninsorAgentBackgroundRead(found.sessionId).catch(() => undefined);
          window.dispatchEvent(
            new CustomEvent("app:background-open-session", { detail: { sessionId: found.sessionId, cwd: found.cwd } }),
          );
        }
      } else {
        deps.onToast?.("Usage: /background, /background list, /background open <sessionId>");
      }
    } catch (e) {
      deps.onToast?.(`Background command failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    clearInput();
    return;
  }

  if (deps.streaming) return;

  if (t === "/code" || t.startsWith("/code ")) {
    const task = t.slice(5).trim();
    const sid = useSessionStore.getState().sessionId;
    useSessionStore.getState().setPlanMode(false);
    if (sid) {
      void ninsorAgentSetPermissionMode(sid, "agent").catch(() => undefined);
    }
    deps.updateText("");
    deps.setCursorPos(0);
    deps.setAttachments([]);
    deps.setImages([]);
    deps.onClearSceneTag?.();
    if (task) {
      await Promise.resolve(deps.onSend(task));
    } else {
      deps.onToast?.("Switched to Code execution mode");
    }
    return;
  }

  if (deps.attachments.length === 0 && deps.images.length === 0 && t.startsWith("/")) {
    const hit = matchPluginSlashCommand(
      t,
      deps.pluginCommands,
      NATIVE_PI_COMMANDS.map((command) => command.name),
    );
    if (hit) {
      runPluginCommand(hit.command, hit.args, (error) =>
        deps.onToast?.(
          localize("composer.send.pluginCommandFailed", "Plugin command /{0} failed: {1}", hit.command.id, error instanceof Error ? error.message : String(error)),
        ),
      );
      deps.updateText("");
      deps.setCursorPos(0);
      return;
    }
  }

  const body = composeMessageBody(t, deps.attachments, deps.sceneTag);
  const inlineAttachments = deps.images;
  const dispatchPromise =
    inlineAttachments.length > 0 && deps.onSendContent
      ? Promise.resolve(
          deps.onSendContent(
            buildContentParts(
              body || localize("composer.send.reviewAttachments", "Please review the following attachments"),
              inlineAttachments,
            ),
          ),
        ).catch((e) => {
          console.error("onSendContent failed", e);
          deps.onToast?.(localize("composer.send.failed", "Send failed: {0}", e instanceof Error ? e.message : String(e)));
        })
      : Promise.resolve(deps.onSend(body || localize("composer.send.defaultGreeting", "Hi")));

  if (body && body.trim()) {
    deps.histRef.current = pushHistory(deps.histRef.current, body);
    deps.histCursorRef.current = deps.histRef.current.items.length;
    deps.draftRef.current = "";
  }
  deps.updateText("");
  deps.setAttachments([]);
  deps.setImages([]);
  deps.onClearSceneTag?.();
  await dispatchPromise;
}

export function enqueue(deps: SendDeps): void {
  const t = deps.text.trim();
  if ((!t && deps.attachments.length === 0 && deps.images.length === 0) || deps.disabled || !deps.apiReady) return;
  const body = composeMessageBody(t, deps.attachments, deps.sceneTag);
  if (deps.images.length > 0) {
    const textPart = body || localize("composer.send.reviewAttachments", "Please review the following attachments");
    const content = buildContentParts(textPart, deps.images);
    deps.onEnqueue?.(textPart, content);
  } else {
    deps.onEnqueue?.(body);
  }
  deps.updateText("");
  deps.setAttachments([]);
  deps.setImages([]);
  deps.onClearSceneTag?.();

  deps.onToast?.(localize("composer.send.queued", "Added to queue; will send automatically when the current reply finishes"));
}
