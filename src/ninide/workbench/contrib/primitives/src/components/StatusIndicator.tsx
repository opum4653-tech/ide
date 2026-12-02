/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo } from "react";
import { localize } from "@ninide/nls";
import type { ProviderId } from "@ninide/shared-types";
import { ClockIcon } from "../icons";

export type ConnectionState = "connected" | "reconnecting" | "disconnected" | "unknown";

export interface StatusIndicatorProps {
  providerId?: ProviderId | string;
  providerLabel?: string;
  modelLabel?: string;
  connection: ConnectionState;
   
  rateLimitRemainingMs?: number;
}

function getConnectionLabel(connection: ConnectionState): string {
  switch (connection) {
    case "connected":
      return localize("primitives.status.connected", "Connected");
    case "reconnecting":
      return localize("primitives.status.reconnecting", "Reconnecting...");
    case "disconnected":
      return localize("primitives.status.disconnected", "Disconnected");
    case "unknown":
    default:
      return localize("primitives.status.unknown", "Unknown");
  }
}

function StatusIndicatorImpl({
  providerId,
  providerLabel,
  modelLabel,
  connection,
  rateLimitRemainingMs,
}: StatusIndicatorProps) {
  const state = getConnectionLabel(connection);
  const stateClass = `status-indicator__state status-indicator__state--${connection}`;
  const providerName = providerLabel ?? providerId;

  if (!providerName) {
    return (
      <div
        className="status-indicator status-indicator--builtin wb-sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label={localize("primitives.status.builtinAria", "Connection status: {0} (NinIDE core)", state)}
        data-connection={connection}
      >
        {null}
        <span className={stateClass} aria-label={localize("primitives.status.connectionAria", "Connection status: {0}", state)} />
      </div>
    );
  }

  return (
    <div
      className="status-indicator"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-connection={connection}
    >
      <span className={stateClass} aria-label={localize("primitives.status.connectionAria", "Connection status: {0}", state)} />
      <span className="status-indicator__provider" title={providerName}>
        {providerName}
      </span>
      {modelLabel ? (
        <>
          <span className="status-indicator__sep" aria-hidden="true">·</span>
          <span className="status-indicator__model" title={modelLabel}>{modelLabel}</span>
        </>
      ) : null}
      {typeof rateLimitRemainingMs === "number" && rateLimitRemainingMs > 0 ? (
        <>
          <span className="status-indicator__sep" aria-hidden="true">·</span>
          <span className="status-indicator__rate-limit" title={localize("primitives.status.rateLimitRemaining", "Rate limit window remaining")}>
            <ClockIcon size="sm" /> {(rateLimitRemainingMs / 1000).toFixed(1)}s
          </span>
        </>
      ) : null}
    </div>
  );
}

export const StatusIndicator = memo(StatusIndicatorImpl);
