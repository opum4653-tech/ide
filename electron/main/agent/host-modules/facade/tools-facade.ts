 







import type { AgentHostState } from "../_state-shape";

export function buildToolsFacade(_state: AgentHostState) {
  return {
    createToolRegistry: (_onChange?: () => void) => null,
    createPiRuntime: () => null,
    createPiSessionFacade: () => null,
    createPiToolExtension: () => null,
    createPiPlanModeFactory: () => null,
  };
}
