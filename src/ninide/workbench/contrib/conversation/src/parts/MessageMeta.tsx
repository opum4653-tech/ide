/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@ninide/nls";
import Hourglass from "lucide-react/dist/esm/icons/hourglass";
import Clock3 from "lucide-react/dist/esm/icons/clock-3";
import Cpu from "lucide-react/dist/esm/icons/cpu";
import Hash from "lucide-react/dist/esm/icons/hash";
import Zap from "lucide-react/dist/esm/icons/zap";
import {
  formatDurationMs,
  formatRelativeTime,
  formatThroughput,
  formatTokenCount,
} from "@/lib/ui/duration";
import { shortModelLabel } from "@/lib/ui/timelineUtils";

function useNowTick(isStreaming: boolean, createdAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isStreaming && Date.now() - createdAt > 60 * 60_000) return;
    const id = window.setInterval(() => setNow(Date.now()), isStreaming ? 1_000 : 30_000);
    return () => window.clearInterval(id);
  }, [isStreaming, createdAt]);
  return now;
}

export function MessageMeta({
  createdAt,
  durationMs,
  isStreaming,
  modelId,
  outputTokens,
  inputTokens,
}: {
  createdAt: number;
  durationMs: number | null;
  isStreaming: boolean;

  modelId?: string;

  outputTokens?: number;

  inputTokens?: number;
}) {

  const now = useNowTick(isStreaming, createdAt);
  const label = isStreaming
    ?  
       
      formatDurationMs(durationMs ?? 0)
    : formatRelativeTime(now - createdAt);
  const detail =
    !isStreaming && typeof durationMs === "number" && durationMs > 0
      ? formatDurationMs(durationMs)
      : null;

  const throughput =
    !isStreaming &&
    typeof outputTokens === "number" &&
    outputTokens > 0 &&
    typeof durationMs === "number" &&
    durationMs >= 1000
      ? outputTokens / (durationMs / 1000)
      : null;
  const ariaLabel = isStreaming
    ? localize("conversation.meta.generating", "Generating, {0}", formatDurationMs(durationMs ?? 0))
    : detail
      ? localize("conversation.meta.elapsed", "{0}, took {1}", label, detail)
      : label;
  const showModelChip = !isStreaming && typeof modelId === "string" && modelId.length > 0;
  return (
    <div
      className={
        "msg__meta" + (isStreaming ? " msg__meta--streaming" : "")
      }
      aria-label={ariaLabel}
      title={ariaLabel}
    >
      <span className="msg__meta-icon" aria-hidden="true">
        {isStreaming ? (
          <Hourglass size={10} strokeWidth={1.75} />
        ) : (
          <Clock3 size={10} strokeWidth={1.75} />
        )}
      </span>
      <span className="msg__meta-time">{label}</span>
      {detail && (
        <span className="msg__meta-detail" aria-hidden="true">
          · {detail}
        </span>
      )}
      {showModelChip && (
        <span className="msg__meta-chip msg__meta-chip--model" title={modelId ?? undefined}>
          <Cpu size={9} strokeWidth={1.75} aria-hidden="true" />
          <span className="msg__meta-chip-text">{shortModelLabel(modelId)}</span>
        </span>
      )}
      {null}
      {!isStreaming && typeof inputTokens === "number" && inputTokens > 0 && (
        <span
          className="msg__meta-chip msg__meta-chip--input"
          title={`${inputTokens} prompt tokens for this turn`}
        >
          <Hash size={9} strokeWidth={1.75} aria-hidden="true" />
          <span className="msg__meta-chip-text">{formatTokenCount(inputTokens)} in</span>
        </span>
      )}
      {null}
      {!isStreaming && typeof outputTokens === "number" && outputTokens > 0 && (
        <span
          className="msg__meta-chip msg__meta-chip--output"
          title={`${outputTokens} completion tokens for this turn`}
        >
          <Zap size={9} strokeWidth={1.75} aria-hidden="true" />
          <span className="msg__meta-chip-text">{formatTokenCount(outputTokens)} out</span>
        </span>
      )}
      {throughput !== null && (
        <span className="msg__meta-chip msg__meta-chip--throughput" title={`${outputTokens} completion tokens in ${formatDurationMs(durationMs!)}`}>
          <Zap size={9} strokeWidth={1.75} aria-hidden="true" />
          <span className="msg__meta-chip-text">{formatThroughput(throughput)} tok/s</span>
        </span>
      )}
    </div>
  );
}
