/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MutableRefObject, Dispatch, SetStateAction } from "react";
import type { LucideIcon } from "lucide-react";
import { localize } from "@ninide/nls";

import { pushHistory, type InputHistory } from "@ninide/ui-contract/input-history";
import {
  NATIVE_PI_COMMANDS,
  matchPluginSlashCommand,
  runPluginCommand,
  type PluginCommandPayload,
} from "@ninide/ui-workbench";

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
  onEnqueue?: (text: string) => void;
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

export function send(deps: SendDeps): void {
  const t = deps.text.trim();
  if (deps.streaming || deps.disabled || !deps.apiReady) return;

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

  let body = t;
  if (deps.attachments.length > 0) {
    const fileList = deps.attachments.map((p) => `- ${p}`).join("\n");
    body = body
      ? `${body}\n\n${localize("contract.blocks.relatedFiles", "Related files:")}\n${fileList}`
      : `${localize("composer.send.reviewFiles", "Please review the following files:")}\n${fileList}`;
  }
   
  if (deps.sceneTag) {
    body = body ? `[${deps.sceneTag.label}] ${body}` : `[${deps.sceneTag.label}]`;
  }

  const inlineAttachments = deps.images;
  if (inlineAttachments.length > 0 && deps.onSendContent) {
    const textPart = body || localize("composer.send.reviewAttachments", "Please review the following attachments");
    const content: SendContentPart[] = [{ type: "text", text: textPart }];
    for (const att of inlineAttachments) {
      if (att.kind === "file") {
        content.push({
          type: "file",
          mediaType: att.mediaType,
          data: att.data,
          ...(att.name ? { name: att.name } : {}),
        });
      } else {
        content.push({
          type: "image",
          mediaType: att.mediaType,
          data: att.data,
          ...(att.name ? { name: att.name } : {}),
        });
      }
    }
     
    if (deps.attachments.length > 0) {
      const fileList = deps.attachments.map((p) => `- ${p}`).join("\n");
      content[0] = { type: "text", text: `${textPart}\n\n${localize("contract.blocks.relatedFiles", "Related files:")}\n${fileList}` };
    }
    void Promise.resolve(deps.onSendContent(content)).catch((e) => {
      console.error("onSendContent failed", e);
      deps.onToast?.(localize("composer.send.failed", "Send failed: {0}", e instanceof Error ? e.message : String(e)));
    });
  } else {
    deps.onSend(body || localize("composer.send.defaultGreeting", "Hi"));
  }

  if (body && body.trim()) {
    deps.histRef.current = pushHistory(deps.histRef.current, body);
    deps.histCursorRef.current = deps.histRef.current.items.length;
    deps.draftRef.current = "";
  }
  deps.updateText("");  
  deps.setAttachments([]);
  deps.setImages([]);
  deps.onClearSceneTag?.();
}

export function enqueue(deps: SendDeps): void {
  const t = deps.text.trim();
  if (!t || deps.disabled || !deps.apiReady) return;
  let body = t;
  if (deps.sceneTag) body = body ? `[${deps.sceneTag.label}] ${body}` : `[${deps.sceneTag.label}]`;
  deps.onEnqueue?.(body);
  deps.updateText("");
  deps.setAttachments([]);
  deps.onClearSceneTag?.();
   
  deps.onToast?.(localize("composer.send.queued", "Added to queue; will send automatically when the current reply finishes"));
}
