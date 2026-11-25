 






import { ToolCallCard } from "../ToolCallCard";
import type { MessagePartRenderProps } from "./registry-defaults";

export function ToolCallMessagePart(props: MessagePartRenderProps) {
  if (props.part.kind !== "tool_call") return null;
  const tc = props.part.toolCall;
  return (
    <ToolCallCard
      tc={tc}
      onOpen={(t) => props.onOpenTool?.(t.toolCallId)}
    />
  );
}
