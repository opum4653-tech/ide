/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../../../../../../../packages/agents/main/src/core/stateShape";

const RELOAD_GRACE_MS = 160;

export async function reloadProfile(
  state: Pick<AgentHostState, "profileReloadPromise">,
  scheduleProfileReload: () => void,
): Promise<void> {
  scheduleProfileReload();

  await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, RELOAD_GRACE_MS));
  await state.profileReloadPromise;
}
