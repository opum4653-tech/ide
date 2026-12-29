/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, type ComponentType, type ReactNode, type RefObject } from "react";
import { Tabs, TabsList, TabsTrigger, WorkbenchWatermark } from "@app/primitives";
import { useSlotEntries } from "@app/runtime/client";
import type { TimelineNode } from "@/lib/ui/timelineUtils";

export type ConversationViewProps = {
   
  view: string;
   
  timeline: readonly TimelineNode[];
   
  renderNode: (args: { node: TimelineNode; index: number }) => ReactNode;
  sessionId?: string;
  streaming: boolean;
  virtualized: boolean;

  scrollRef?: RefObject<HTMLElement | null>;
   
  fallback: ReactNode;
};

export type ConversationViewPayload = { label?: string };

function nodeKey(node: TimelineNode, index: number): string {
  return node.kind === "message" ? `message-${index}` : node.key;
}

const EMPTY_VIEWS: readonly { key: string; label: string }[] = Object.freeze([]);

function labelOf(payload: unknown, key: string): string {
  if (payload !== null && typeof payload === "object" && "label" in payload) {

    const raw = (payload as { label?: unknown }).label;
    if (typeof raw === "string" && raw.length > 0) return raw;
  }
  return key;
}

export function useConversationViews(): readonly { key: string; label: string }[] {
  const entries = useSlotEntries("conversation.view");
  return useMemo(() => {
    if (entries.length === 0) return EMPTY_VIEWS;
    const rows = entries
      .map((entry) => {
        const key = entry.options?.key;
        if (typeof key !== "string" || key.length === 0) return null;
        return {
          key,
          label: labelOf(entry.options?.payload, key),
          order: typeof entry.options?.order === "number" ? entry.options.order : 0,
          priority: typeof entry.options?.priority === "number" ? entry.options.priority : 0,
        };
      })
      .filter((row): row is { key: string; label: string; order: number; priority: number } => row !== null);

    const byKey = new Map<string, { key: string; label: string; order: number; priority: number }>();
    for (const row of rows) {
      const prev = byKey.get(row.key);
      if (!prev || row.priority >= prev.priority) byKey.set(row.key, row);
    }
    return [...byKey.values()]
      .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))
      .map(({ key, label }) => ({ key, label }));
  }, [entries]);
}

type ViewImpl = ComponentType<ConversationViewProps>;

function asViewImpl(component: unknown): ViewImpl | undefined {
  if (typeof component !== "function") return undefined;

  return component as ViewImpl;
}

function pickViewComponent(
  entries: readonly { options?: { key?: string; priority?: number }; component: unknown }[],
  view: string,
): ViewImpl | undefined {
  let best: ViewImpl | undefined;
  let bestPriority = Number.NEGATIVE_INFINITY;
  for (const entry of entries) {
    if (entry.options?.key !== view) continue;
    const impl = asViewImpl(entry.component);
    if (!impl) continue;
    const priority = typeof entry.options?.priority === "number" ? entry.options.priority : 0;
    if (priority >= bestPriority) {
      bestPriority = priority;
      best = impl;
    }
  }
  return best;
}

export function ConversationViewOutlet(props: ConversationViewProps): ReactNode {
  const entries = useSlotEntries("conversation.view");
  const Impl = pickViewComponent(entries, props.view);
  if (!Impl) return props.fallback;
  return <Impl {...props} />;
}

export function ConversationViewTabs({
  active,
  views,
  onChange,
  liveLabel = "Chat",
}: {
  active: string;
  views: readonly { key: string; label: string }[];
  onChange: (view: string) => void;
  liveLabel?: string;
}): ReactNode {
  if (views.length === 0) return null;
  const items = [{ key: "live", label: liveLabel }, ...views];
  return (
    <Tabs value={active} onValueChange={onChange}>
      <TabsList className="conversation-view-tabs" aria-label="Conversation views">
        {items.map((item) => (
          <TabsTrigger
            key={item.key}
            value={item.key}
            data-view-tab={item.key}
            className={
              item.key === active
                ? "conversation-view-tabs__tab conversation-view-tabs__tab--active"
                : "conversation-view-tabs__tab"
            }
          >
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function ConversationResultView({
  timeline,
  renderNode,
  sessionId,
}: ConversationViewProps): ReactNode {
  const nodes = useMemo(() => {
    let lastAssistant = -1;
    for (let i = timeline.length - 1; i >= 0; i -= 1) {
      const node = timeline[i];
      if (node.kind === "message" && node.message.role === "assistant") {
        lastAssistant = i;
        break;
      }
    }
    if (lastAssistant < 0) return [];
     
    const out: { node: TimelineNode; index: number }[] = [{ node: timeline[lastAssistant], index: lastAssistant }];
    for (let i = lastAssistant + 1; i < timeline.length; i += 1) {
      if (timeline[i].kind !== "message") out.push({ node: timeline[i], index: i });
    }
    return out;
  }, [timeline]);

  if (nodes.length === 0) {
    return (
      <div className="conversation-view-result conversation-view-result--empty" data-view="result" data-session={sessionId}>
        <WorkbenchWatermark surface="chat" compact subtitle="The assistant has not responded in this turn yet." />
      </div>
    );
  }
  return (
    <div className="conversation-view-result" data-view="result" data-session={sessionId}>
      {nodes.map(({ node, index }) => (
        <div key={nodeKey(node, index)} className="conversation-view-result__node">
          {renderNode({ node, index })}
        </div>
      ))}
    </div>
  );
}

export function ConversationContentView({
  timeline,
  renderNode,
  sessionId,
}: ConversationViewProps): ReactNode {
  const nodes = useMemo(
    () =>
      timeline
        .map((node, index) => ({ node, index }))
        .filter(({ node }) => node.kind === "message"),
    [timeline],
  );

  if (nodes.length === 0) {
    return (
      <div className="conversation-view-content conversation-view-content--empty" data-view="content" data-session={sessionId}>
        <WorkbenchWatermark surface="chat" compact subtitle="No messages yet." />
      </div>
    );
  }
  return (
    <div className="conversation-view-content" data-view="content" data-session={sessionId}>
      {nodes.map(({ node, index }) => (
        <div key={nodeKey(node, index)} className="conversation-view-content__node">
          {renderNode({ node, index })}
        </div>
      ))}
    </div>
  );
}
