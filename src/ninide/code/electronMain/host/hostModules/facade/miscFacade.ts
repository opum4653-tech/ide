/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentHostState } from "../stateShape";
import {
  reloadMcp as reloadMcpImpl,
  runMcpAuthorization as runMcpAuthorizationImpl,
  authorizeMcp as authorizeMcpImpl,
  cancelMcpAuthorization as cancelMcpAuthorizationImpl,
  mcpStatus as mcpStatusImpl,
  mcpCapabilityGovernance as mcpCapabilityGovernanceImpl,
} from "../mcpRuntime";
import {
  harnessCursorPath as harnessCursorPathImpl,
  getHarnessCursorStore as getHarnessCursorStoreImpl,
  harnessResumeTokenPath as harnessResumeTokenPathImpl,
  getHarnessResumeToken as getHarnessResumeTokenImpl,
  setHarnessResumeToken as setHarnessResumeTokenImpl,
  readHarnessSessionCursors as readHarnessSessionCursorsImpl,
  writeHarnessSessionCursors as writeHarnessSessionCursorsImpl,
  getHarnessSessionCursors as getHarnessSessionCursorsImpl,
  setHarnessSessionCursors as setHarnessSessionCursorsImpl,
} from "../harnessCursors";

export function buildMiscFacade(state: AgentHostState) {
  return {
     
    reloadMcp: () => reloadMcpImpl(state),
    runMcpAuthorization: (serverName: string, signal?: AbortSignal) =>
      runMcpAuthorizationImpl(state, serverName, signal),
    authorizeMcp: (serverName: string, signal?: AbortSignal) =>
      authorizeMcpImpl(state, serverName, signal),
    cancelMcpAuthorization: (serverName: string) => cancelMcpAuthorizationImpl(state, serverName),
    mcpStatus: () => mcpStatusImpl(state),
    mcpCapabilityGovernance: () => mcpCapabilityGovernanceImpl(state),
     
    harnessCursorPath: () => harnessCursorPathImpl(),
    getHarnessCursorStore: () => getHarnessCursorStoreImpl(),
    harnessResumeTokenPath: () => harnessResumeTokenPathImpl(),
    getHarnessResumeToken: () => getHarnessResumeTokenImpl(),
    setHarnessResumeToken: (token: unknown) => setHarnessResumeTokenImpl(token),
    readHarnessSessionCursors: () => readHarnessSessionCursorsImpl(),
    writeHarnessSessionCursors: (cursors: Record<string, unknown>) =>
      writeHarnessSessionCursorsImpl(cursors),
    getHarnessSessionCursors: () => getHarnessSessionCursorsImpl(),
    setHarnessSessionCursors: (cursors: unknown) => setHarnessSessionCursorsImpl(cursors),
  };
}
