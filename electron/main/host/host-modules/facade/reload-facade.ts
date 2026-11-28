 







import type { AgentHostState } from "../_state-shape";
import { reloadProfile as reloadProfileImpl } from "../_surface/reload-profile";
import {
  captureReloadableContextServices as captureReloadableContextServicesImpl,
  restoreCapturedContextServices as restoreCapturedContextServicesImpl,
} from "../context-services-snapshot";
import { scheduleProfileReload } from "../profile-reload-transaction";

export function buildReloadFacade(state: AgentHostState) {
  return {
    reloadProfile: async (): Promise<void> => reloadProfileImpl(state, scheduleProfileReload),
    captureReloadableContextServices: () => captureReloadableContextServicesImpl(),
    restoreCapturedContextServices: (captured: Map<string, unknown>) =>
      restoreCapturedContextServicesImpl(captured),
  };
}
