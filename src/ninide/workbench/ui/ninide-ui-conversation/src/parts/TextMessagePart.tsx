 










import { useThemeSnapshot } from "@ninide/ui-theme/client";
import { ConversationMarkdown } from "../conversation-slots";
import type { MessagePartRenderProps } from "./registry-defaults";

export function TextMessagePart(props: MessagePartRenderProps) {
   
   
  const currentTheme = useThemeSnapshot((s) => s.current());
   
  if (props.part.kind !== "text") return null;
  const resolvedTheme = (props.theme ?? currentTheme) as "light" | "dark";
  return (
    <ConversationMarkdown
      text={props.part.text}
      streaming={props.isStreaming}
      complete={props.complete}
      markdownTheme="loose"
      theme={resolvedTheme}
      config={props.markdownConfig as never}
    />
  );
}
