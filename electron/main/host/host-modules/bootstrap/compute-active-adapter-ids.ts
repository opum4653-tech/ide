 
























import { type AgentHostState } from "../_state-shape";

 


export interface ComputeActiveAdapterIdsDeps {
  state: AgentHostState;
}

 











export function computeActiveAdapterIds(deps: ComputeActiveAdapterIdsDeps): Set<string> {
  const { state } = deps;
  const ids = new Set<string>();
  for (const entry of state.piExtensionStatuses) {
    if (entry.mode !== "adapter") continue;
    ids.add(entry.id);
    if (entry.adapter) ids.add(entry.adapter.replace(/^ninide-/, ""));
  }
  return ids;
}
