 




























import { useSessionStore } from "@/stores/session-store";
import { useSessionsStore } from "@/stores/sessions-store";

export interface AbandonInFlightStreamOptions {
   
  sessionId: string;
   

  reason: string;
   


  status?: "failed" | "completed";
   



  error?: { message: string; code?: string };
}

 







export function abandonInFlightStream(
  opts: AbandonInFlightStreamOptions,
): void {
  const { sessionId, reason, status = "failed" } = opts;
  const session = useSessionStore.getState();

   
   
   
  const focusedHere =
    !session.sessionId || !sessionId || session.sessionId === sessionId;
  if (focusedHere) {
    session.abandonStreamingMessage(reason, opts.error);
    session.setStreaming(false);
  }

  useSessionsStore.getState().upsert({ sessionId, status });
}