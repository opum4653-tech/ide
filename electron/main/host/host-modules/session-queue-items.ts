 















import type { AgentSession } from "@earendil-works/pi-coding-agent";

 





export interface PublicQueueItem {
  itemId: string;
  mode: "queue" | "steer";
  content: Array<{ type: "text"; text: string } | { type: "image"; mediaType: string; data?: string; name?: string }>;
}

 



export function publicQueueItems(activeSession: AgentSession | null): readonly PublicQueueItem[] {
  if (!activeSession) return [];
  const items: PublicQueueItem[] = [];
  for (const text of activeSession.getSteeringMessages()) {
    items.push({ itemId: `steer:${text}`, mode: "steer", content: [{ type: "text", text }] });
  }
  for (const text of activeSession.getFollowUpMessages()) {
    items.push({ itemId: `queue:${text}`, mode: "queue", content: [{ type: "text", text }] });
  }
  return items;
}
