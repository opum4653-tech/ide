/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo } from "react";
import type { ProviderId } from "@ninide/shared-types";
import { ClockIcon } from "./icons";

export type ConnectionState = "connected" | "reconnecting" | "disconnected" | "unknown";

export interface StatusIndicatorProps {
  providerId?: ProviderId | string;
  providerLabel?: string;
  modelLabel?: string;
  connection: ConnectionState;
   
  rateLimitRemainingMs?: number;
}

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  connected: "已连接",
  reconnecting: "重连中…",
  disconnected: "已断开",
  unknown: "未知",
};

function StatusIndicatorImpl({
  providerId,
  providerLabel,
  modelLabel,
  connection,
  rateLimitRemainingMs,
}: StatusIndicatorProps) {
  const state = CONNECTION_LABEL[connection] ?? CONNECTION_LABEL.unknown;
  const stateClass = `status-indicator__state status-indicator__state--${connection}`;
  const providerName = providerLabel ?? providerId;

  if (!providerName) {
    return (
      <div
        className="status-indicator status-indicator--builtin wb-sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label={`连接状态：${state}（ninide 内核）`}
        data-connection={connection}
      >
        {null}
        <span className={stateClass} aria-label={`连接状态：${state}`} />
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
      <span className={stateClass} aria-label={`连接状态：${state}`} />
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
          <span className="status-indicator__rate-limit" title="速率限制窗口剩余">
            <ClockIcon size="sm" /> {(rateLimitRemainingMs / 1000).toFixed(1)}s
          </span>
        </>
      ) : null}
    </div>
  );
}

export const StatusIndicator = memo(StatusIndicatorImpl);
