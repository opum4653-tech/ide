/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ToolCallCard } from "../components/UnifiedChatCard";
import type { MessagePartRenderProps } from "./registryDefaults";

export function ToolCallMessagePart(props: MessagePartRenderProps) {
  if (props.part.kind !== "tool_call") return null;
  const tc = props.part.toolCall;
  return (
    <ToolCallCard
      tc={tc}
      onOpen={(t) => props.onOpenTool?.(t.toolCallId)}
      onToast={props.onToast}
    />
  );
}
