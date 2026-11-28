 









import type { PiSessionRuntime } from "../../pi-session-runtime";
import type { PiRuntimeCoordinator } from "../../pi-runtime-coordinator";
import { enqueueLifecycle as enqueueLifecycleImpl } from "../lifecycle";

export interface RuntimeFacadeHandles {
  piSessionRuntime: PiSessionRuntime;
  piRuntimeCoordinator: PiRuntimeCoordinator;
}

export function buildRuntimeFacade(handles: RuntimeFacadeHandles) {
  return {
    enqueueLifecycle: <T>(operation: () => Promise<T>) => enqueueLifecycleImpl(operation),
    piSessionRuntimeDispose: () => handles.piSessionRuntime.dispose(),
    piRuntimeCoordinatorReload: (reason: string) =>
      handles.piRuntimeCoordinator.reload(reason),
  };
}
