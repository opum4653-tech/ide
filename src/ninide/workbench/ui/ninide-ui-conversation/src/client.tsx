 















import type { UiRuntimeContext } from "@ninide/ui-slots";
import { ChatView } from "./ChatView";
import { ConversationContentView, ConversationResultView } from "./conversation-view";

 
const REGISTRANT = "@ninide/ui-conversation";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposers = [
    ctx.slots.register(
      {
        name: "conversation",
        kind: "single",
        scope: "session-maybe",
        registrant: REGISTRANT,
      },
      ChatView as never
    ),
     
     
     
    ctx.slots.register(
      {
        name: "conversation.view",
        kind: "keyed",
        scope: "session",
        key: "result",
        id: "conversation.view:result",
        order: 20,
        registrant: REGISTRANT,
        payload: { label: "Result" },
      },
      ConversationResultView as never
    ),
    ctx.slots.register(
      {
        name: "conversation.view",
        kind: "keyed",
        scope: "session",
        key: "content",
        id: "conversation.view:content",
        order: 30,
        registrant: REGISTRANT,
        payload: { label: "Content" },
      },
      ConversationContentView as never
    ),
  ];
  return () => {
    for (const dispose of disposers) dispose();
  };
}
