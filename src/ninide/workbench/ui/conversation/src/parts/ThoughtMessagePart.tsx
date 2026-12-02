/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { useThemeSnapshot } from "@ninide/ui-theme/client";
import { Hourglass, Clock3 } from "lucide-react";
import { ConversationMarkdown } from "../conversationSlots";
import { formatDurationMs } from "@/lib/ui/duration";
import type { MessagePartRenderProps } from "./registryDefaults";

export function ThoughtMessagePart(props: MessagePartRenderProps) {
   
  const currentTheme = useThemeSnapshot((s) => s.current());
  const [tickMs, setTickMs] = useState<number | null>(null);

  useEffect(() => {
    if (!props.isStreaming || props.complete) return;
    const start = Date.now();
    setTickMs(0);
    const handle = window.setInterval(() => setTickMs(Date.now() - start), 500);
    return () => window.clearInterval(handle);
  }, [props.isStreaming, props.complete]);
  if (props.part.kind !== "thought") return null;

  const resolvedTheme = (props.theme ?? currentTheme) as "light" | "dark";

  const streaming = props.isStreaming && !props.complete;

  const elapsedText =
    tickMs === null || tickMs < 1000
      ? ""
      : streaming
        ? `· ${formatDurationMs(tickMs)}`
        : `Thought for ${formatDurationMs(tickMs)}`;

  return (
    <details
      className={
        "msg__thought" +
        (props.isStreaming && !props.complete ? " msg__thought--streaming" : "")
      }
      data-thinking-streaming={props.isStreaming && !props.complete ? "true" : "false"}
      data-thinking-complete={props.complete ? "true" : "false"}
    >
      <summary>
        <span className="msg__thought-icon" aria-hidden="true">
          {props.isStreaming && !props.complete ? (
            <Hourglass size={12} strokeWidth={1.75} className="msg__thought-icon-stream" />
          ) : (
            <Clock3 size={12} strokeWidth={1.75} />
          )}
        </span>
        <span className={"msg__thought-label" + (streaming ? " ob-shining-text" : "")}>
          {streaming ? "Thinking" : "Reasoning"}
        </span>
        <span className="msg__thought-elapsed">{elapsedText}</span>
      </summary>
      <div className="msg__thought-body">
        <ConversationMarkdown
          text={props.part.text}
          streaming={props.isStreaming}
          complete={props.complete}
          markdownTheme="reasoning"
          theme={resolvedTheme}
          config={props.markdownConfig as never}
        />
      </div>
    </details>
  );
}
