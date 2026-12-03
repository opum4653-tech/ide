/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComponentType } from "react";
import type { MessagePart } from "@ninide/ui-state/session-store";
import { TextMessagePart } from "./TextMessagePart";
import { ThoughtMessagePart } from "./ThoughtMessagePart";
import { FileMessagePart } from "./FileMessagePart";
import { ToolCallMessagePart } from "./ToolCallMessagePart";

export type MessagePartRenderProps = {
  part: MessagePart;
  messageId: string;
  isStreaming: boolean;
  complete: boolean;
  isLastPart?: boolean;
  theme?: "light" | "dark";
  markdownConfig?: unknown;
  onOpenTool?: (toolCallId: string) => void;
  onToast?: (msg: string) => void;
};

export type MessagePartKindMap = {
  text: ComponentType<MessagePartRenderProps>;
  thought: ComponentType<MessagePartRenderProps>;
  file: ComponentType<MessagePartRenderProps>;
  tool_call: ComponentType<MessagePartRenderProps>;
};

export const DEFAULT_PART_RENDERERS: MessagePartKindMap = {
  text: TextMessagePart,
  thought: ThoughtMessagePart,
  file: FileMessagePart,
  tool_call: ToolCallMessagePart,
};

export type MessagePartKind = keyof MessagePartKindMap;

export const defaultPartRenderers: Readonly<
  Record<MessagePartKind, ComponentType<MessagePartRenderProps>>
> = DEFAULT_PART_RENDERERS;
