import { describe, expect, it } from "vitest";
import { useSessionStore } from "./session-store";

describe("session history loading", () => {
  it("ignores completion from an inactive session and resets on session change", () => {
    const state = useSessionStore.getState();
    state.setSession("session-a");
    state.setHistoryLoading("session-a", true);

    state.setHistoryLoading("session-b", false);
    expect(useSessionStore.getState().historyLoading).toBe(true);

    state.setSession("session-b");
    expect(useSessionStore.getState().historyLoading).toBe(false);
  });
});
