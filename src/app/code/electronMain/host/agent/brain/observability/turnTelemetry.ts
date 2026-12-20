/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  TurnTelemetryTracker,
  type TurnTelemetryMetrics,
} from "@app/agent";

export {
  TurnTelemetryTracker,
  type TurnTelemetryEventInput,
  type TurnTelemetryMetrics,
  type TurnTelemetryUsagePayload,
} from "@app/agent";

const sharedTracker = new TurnTelemetryTracker();

export function recordSessionTurnTelemetry(
  sessionId: string,
  event: Parameters<TurnTelemetryTracker["recordEvent"]>[1],
): TurnTelemetryMetrics | undefined {
  return sharedTracker.recordEvent(sessionId, event);
}

export function getLastTurnTelemetry(sessionId: string): TurnTelemetryMetrics | undefined {
  return sharedTracker.getSnapshot(sessionId);
}

export function resetTurnTelemetryForTests(sessionId?: string): void {
  sharedTracker.reset(sessionId);
}
