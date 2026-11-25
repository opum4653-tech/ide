 








import type { AgentHostState } from "../_state-shape";

export function buildSessionHelpersFacade(_state: AgentHostState) {
  return {
    isCurrentSessionPath: (sessionPath: string | undefined, cwd: string | undefined): boolean =>
      sessionPath !== undefined && cwd !== undefined && sessionPath.startsWith(cwd),
    selectedProfileDirectory: (): string => {
      const profileOptions = _state.profileOptions;
      return profileOptions?.profileDir ?? "";
    },
  };
}
