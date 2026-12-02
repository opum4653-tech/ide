/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { PiSessionRuntime } from "../../piSessionRuntime";
import type { PiRuntimeCoordinator } from "../../piRuntimeCoordinator";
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
