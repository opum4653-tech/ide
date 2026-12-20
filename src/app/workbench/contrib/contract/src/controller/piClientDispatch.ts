/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  PermissionRequest,
  PromptComplete,
  SessionSummaryEvent,
  SessionUpdate,
  SubagentLiveEvent,
  TurnErrorEvent,
} from "@app/shared-types";
import type { QuestionRequest } from "@app/ui-state/question-store";

export type SequencedPiPayload = {
  sequence?: number;
  sessionSequence?: number;
  eventVersion?: 1;
  timestamp?: string;
};

export interface PiEventHandlers<TPluginEvent = unknown, TExtUiEvent = unknown> {
  onUpdate?: (u: SessionUpdate & { __sessionId?: string } & SequencedPiPayload) => void;
  onPermission?: (p: PermissionRequest) => void;
  onComplete?: (p: PromptComplete & SequencedPiPayload) => void;
  onSummary?: (s: SessionSummaryEvent) => void;
  onMcpStatus?: (p: unknown) => void;
  onFolderTrust?: (p: unknown) => void;
  onPlanMode?: (p: unknown) => void;
  onRequestResolved?: (p: unknown) => void;
  onPermissionMode?: (p: unknown) => void;
  onModelsUpdate?: (p: unknown) => void;
  onTaskUpdate?: (p: unknown) => void;
  onQuestion?: (q: QuestionRequest) => void;
  onAgentDied?: (p: { reason: string }) => void;
  onSubagent?: (e: SubagentLiveEvent) => void;
  onTurnError?: (e: TurnErrorEvent & SequencedPiPayload) => void;
  onExtensionUi?: (event: TExtUiEvent) => void;
  onPluginEvent?: (event: TPluginEvent) => void;
}

export function dispatchPiEventWithNormalizer<TPluginEvent, TExtUiEvent>(
  handlers: PiEventHandlers<TPluginEvent, TExtUiEvent>,
  channel: string,
  payload: unknown,
  normalize: (raw: unknown) => (SessionUpdate & { __sessionId?: string } & SequencedPiPayload) | undefined,
): void {
  if (channel === "pi://update") {
    const update = normalize(payload);
    if (update) handlers.onUpdate?.(update);
    return;
  }
  const map: Record<string, ((p: unknown) => void) | undefined> = {
    "pi://complete": handlers.onComplete as ((p: unknown) => void) | undefined,
    "pi://turn-error": handlers.onTurnError as ((p: unknown) => void) | undefined,
    "pi://permission-mode": handlers.onPermissionMode,
    "pi://mcp-status": handlers.onMcpStatus,
    "pi://folder-trust": handlers.onFolderTrust,
    "pi://plan-mode": handlers.onPlanMode,
    "pi://models-update": handlers.onModelsUpdate,
    "pi://task-update": handlers.onTaskUpdate,
    "pi://subagent": handlers.onSubagent as ((p: unknown) => void) | undefined,
  };
  map[channel]?.(payload);
}
