 





















import type { AgentHostState } from "../_state-shape";

const RELOAD_GRACE_MS = 160;

export async function reloadProfile(
  state: Pick<AgentHostState, "profileReloadPromise">,
  scheduleProfileReload: () => void,
): Promise<void> {
  scheduleProfileReload();
   
   
   
   
   
  await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, RELOAD_GRACE_MS));
  await state.profileReloadPromise;
}
