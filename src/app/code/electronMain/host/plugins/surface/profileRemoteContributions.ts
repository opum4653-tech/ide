/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { RemoteContribution } from "../../../../../../../packages/agents/main/src/core/stateShape";

export function listProfileRemoteContributions(
  state: { profileRemoteContributions: Map<string, RemoteContribution> },
): RemoteContribution[] {
  return [...state.profileRemoteContributions.values()].map((contribution) => ({
    ...contribution,
    descriptors: contribution.descriptors.map((descriptor: RemoteContribution["descriptors"][number]) => ({ ...descriptor })),
  }));
}
