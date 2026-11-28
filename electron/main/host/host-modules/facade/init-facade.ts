 







import type { AgentHostState } from "../_state-shape";

export function buildInitFacade(_state: AgentHostState) {
  return {
    init: async (_opts?: unknown) => undefined,
    waitUntilReady: async () => undefined,
    ensureTypertReady: async () => undefined,
  };
}
