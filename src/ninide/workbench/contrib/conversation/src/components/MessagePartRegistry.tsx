/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Fragment, useMemo } from "react";
import type { ComponentType } from "react";
import { useSlotComponents } from "@ninide/ui-runtime/client";
import type { MessagePart } from "@ninide/ui-state/session-store";
import {
  defaultPartRenderers,
  type MessagePartKind,
  type MessagePartRenderProps,
} from "../parts/registryDefaults";
import { ToolGroupSummary } from "../parts/ToolGroupSummary";
import { buildPartRenderables } from "@/lib/ui/messagePartRenderables";

export function MessagePartRegistry({
  parts: partsProp,
  isStreaming,
  messageId,
  complete,
  theme,
  markdownConfig,
  onOpenTool,
  onToast,
}: Omit<MessagePartRenderProps, "part"> & {
  parts: readonly MessagePart[];
  messageId: string;
}) {

  const partRenderables = useMemo(() => buildPartRenderables(partsProp), [partsProp]);

  return (
    <>
      {partRenderables.map((item, i) => {
        if (item.type === "cluster") {
          return (
            <ToolGroupSummary
              key={`${messageId}-cluster-${i}-${item.cluster.toolCallIds.join("_")}`}
              cluster={item.cluster}
              onOpenTool={(tc) => onOpenTool?.(tc.toolCallId)}
            />
          );
        }
        return (
          <PartDispatcher
            key={`${messageId}-${i}-${item.part.kind}`}
            part={item.part}
            messageId={messageId}
            isStreaming={isStreaming}
            complete={complete}
            isLastPart={i === partRenderables.length - 1}
            theme={theme}
            markdownConfig={markdownConfig}
            onOpenTool={onOpenTool}
            onToast={onToast}
          />
        );
      })}
    </>
  );
}

function PartDispatcher(props: MessagePartRenderProps) {
  const kind = props.part.kind as MessagePartKind;

  const slotName = slotNameForKind(kind);
  const impls = useSlotComponents(slotName);
  const PluginImpl = impls[0] as ComponentType<MessagePartRenderProps> | undefined;
  const DefaultImpl = defaultPartRenderers[kind];
  const Impl = PluginImpl ?? DefaultImpl;
  if (!Impl) return null;
  return (
    <Impl
      part={props.part}
      messageId={props.messageId}
      isStreaming={props.isStreaming}
      complete={props.complete}
      theme={props.theme}
      markdownConfig={props.markdownConfig}
      onOpenTool={props.onOpenTool}
      onToast={props.onToast}
    />
  );
}

function slotNameForKind(kind: MessagePartKind): string {
  return `conversation.message.${kind}`;
}

export { buildPartRenderables as buildRenderables } from "@/lib/ui/messagePartRenderables";
export type { PartRenderable } from "@/lib/ui/messagePartRenderables";

export const __test__ = {
  slotNameForKind,
  PartDispatcher,
};

void Fragment;
