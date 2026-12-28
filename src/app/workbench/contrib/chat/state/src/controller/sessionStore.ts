/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";
import {
  MAX_INACTIVE_SESSION_SNAPSHOTS,
  clearSessionTurnCancelled,
  createEmptySlice,
  isSessionTurnCancelled,
  markSessionTurnCancelled,
} from "./session/snapshots";
import { createActiveSessionActions } from "./session/active";
import { createStreamingSessionActions } from "./session/streaming";
import { createBackgroundSessionActions } from "./session/background";
import type {
  ChatMessage,
  MessageError,
  MessagePart,
  PlanProposal,
  PlanProposalStatus,
  SessionSlice,
  ToolCallView,
  UiSessionActions,
  UiSessionState,
  UserContentPart,
} from "./session/types";

export {
  MAX_INACTIVE_SESSION_SNAPSHOTS,
  clearSessionTurnCancelled,
  isSessionTurnCancelled,
  markSessionTurnCancelled,
};
export type {
  ChatMessage,
  MessageError,
  MessagePart,
  PlanProposal,
  PlanProposalStatus,
  SessionSlice,
  ToolCallView,
  UserContentPart,
};

export const useSessionStore = create<UiSessionState & UiSessionActions>((set, get) => ({
  sessionId: null,
  ...createEmptySlice(),
  pendingSessionIds: new Set<string>() as ReadonlySet<string>,
  runningSessionIds: new Set<string>() as ReadonlySet<string>,
  unreadCompletedSessionIds: new Set<string>() as ReadonlySet<string>,
  erroredSessionIds: new Set<string>() as ReadonlySet<string>,
  taskVersion: 0,
  artifactVersion: 0,
  planProposals: {},
  dismissedErrorIds: new Set<string>() as ReadonlySet<string>,
  sessionSlices: {},
  ...createActiveSessionActions(set, get),
  ...createStreamingSessionActions(set, get),
  ...createBackgroundSessionActions(set, get),
}));

export function registerForeignUpdateListener(
  _sessionId: string,
  _onUpdate: (update: unknown) => void,
): () => void {
  return () => {};
}
