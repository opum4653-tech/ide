/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CSSProperties } from "react";

export type ChatMinimapSegmentKind =
  | "user"
  | "assistant"
  | "tool"
  | "system"
  | "compaction"
  | "branch";

export interface ChatMinimapSegment {
  id: string;
  kind: ChatMinimapSegmentKind;
  label?: string;
}

export interface ChatMinimapProps {
   
  segments: ChatMinimapSegment[];
   
  activeId?: string;
   
  onJump?: (id: string) => void;
  className?: string;
   
  label?: string;
}

export function minimapColor(kind: ChatMinimapSegmentKind): string {
  switch (kind) {
    case "user":
      return "var(--wb-accent)";
    case "assistant":
      return "var(--wb-fg-primary)";
    case "tool":
      return "var(--wb-warning)";
    case "system":
      return "var(--wb-fg-tertiary)";
    case "compaction":
      return "var(--wb-success)";
    case "branch":
      return "var(--wb-danger)";
    default:
      return "var(--wb-fg-tertiary)";
  }
}

export function ChatMinimap({
  segments,
  activeId,
  onJump,
  className,
  label = "Conversation minimap",
}: ChatMinimapProps) {
  if (segments.length === 0) return null;

  return (
    <div
      className={"chat-minimap" + (className ? ` ${className}` : "")}
      role="navigation"
      aria-label={label}
      data-testid="chat-minimap"
    >
      {segments.map((segment) => {
        const active = segment.id === activeId;
        const style: CSSProperties = {
          backgroundColor: minimapColor(segment.kind),
          ...(active ? { outline: "2px solid var(--wb-accent)", outlineOffset: "1px" } : {}),
        };
        return (
          <button
            key={segment.id}
            type="button"
            className={"chat-minimap__block" + (active ? " chat-minimap__block--active" : "")}
            style={style}
            title={segment.label ?? segment.kind}
            aria-label={segment.label ?? segment.kind}
            aria-current={active ? "true" : undefined}
            data-testid={`chat-minimap-block-${segment.id}`}
            onClick={() => onJump?.(segment.id)}
          />
        );
      })}
    </div>
  );
}
