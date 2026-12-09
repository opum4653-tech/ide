/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useVirtualizer } from "@tanstack/react-virtual";
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { TimelineNode } from "@/lib/ui/timelineUtils";

export const VIRTUAL_THRESHOLD = 20;
export const VIRTUAL_OVERSCAN = 6;
export const FOLLOW_TOLERANCE_PX = 64;
export const PIN_STICKY_THRESHOLD_PX = 12;

export type VirtualizedRenderItem = (args: {
  node: TimelineNode;
  index: number;
}) => ReactNode;

export function getTimelineKey(node: TimelineNode): string {
  if (node.kind === "message") return node.message.id;
  return node.key;
}

export function estimateNodeSize(node: TimelineNode | undefined, fallback = 200): number {
  if (!node) return fallback;
  if (node.kind === "date-divider" || node.kind === "model-divider") return 28;
  if (node.kind === "message") {
    const msg = node.message;
    const base = msg.role === "user" ? 64 : 120;
     
    const parts = msg.parts?.length ?? 0;
    const hasHeavyPart = msg.parts?.some(
      (p: unknown) =>
        typeof p === "object" &&
        p !== null &&
        "kind" in p &&
        ((p as { kind: string }).kind === "code" || (p as { kind: string }).kind === "tool-call"),
    );
    const heavyAdj = hasHeavyPart ? 80 : 0;
    return base + parts * 64 + heavyAdj;
  }
  return fallback;
}

export type VirtualizedHandle = {
  scrollToBottom: (opts?: { smooth?: boolean }) => void;
  scrollToIndex: (index: number, opts?: { smooth?: boolean; align?: "start" | "center" | "end" }) => void;
  isFollowing: () => boolean;
   
  setFollowing: (value: boolean) => void;
};

export const VirtualizedMessageList = memo(function VirtualizedMessageList({
  timeline,
  scrollRef,
  renderItem,
  estimateSize = 200,
  overscan = VIRTUAL_OVERSCAN,
  handleRef,
}: {
  timeline: TimelineNode[];
  scrollRef: React.RefObject<HTMLElement>;
  renderItem: VirtualizedRenderItem;
   
  estimateSize?: number;
   
  overscan?: number;
   
  handleRef?: React.MutableRefObject<VirtualizedHandle | null>;
}) {
  const virtualizer = useVirtualizer({
    count: timeline.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => estimateNodeSize(timeline[index], estimateSize),
    overscan,
    getItemKey: (index) =>
      getTimelineKey(
        timeline[index] ?? { kind: "date-divider", label: "", key: String(index) },
      ),
  });

  const totalSize = virtualizer.getTotalSize();
  const items = virtualizer.getVirtualItems();

  const followingRef = useRef(true);
  const setFollowing = useCallback((value: boolean) => {
    followingRef.current = value;
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const distance = el.scrollHeight - el.clientHeight - el.scrollTop;
      followingRef.current = distance <= FOLLOW_TOLERANCE_PX;
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, [scrollRef]);

  const prefersReducedMotion = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    prefersReducedMotion.current = mq.matches;
    const listener = (e: MediaQueryListEvent) => {
      prefersReducedMotion.current = e.matches;
    };
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, []);

  const smooth = useCallback(
    (requested?: boolean) => requested !== false && !prefersReducedMotion.current,
    [],
  );

  const lastIndexRef = useRef(0);
  useEffect(() => {
    lastIndexRef.current = Math.max(0, timeline.length - 1);
  }, [timeline.length]);

  const scrollToBottom = useCallback(
    (opts?: { smooth?: boolean }) => {
      const el = scrollRef.current;
      if (!el) return;
      virtualizer.scrollToIndex(lastIndexRef.current, {
        align: "end",
        behavior: smooth(opts?.smooth) ? "smooth" : "auto",
      });
      setFollowing(true);
    },
    [scrollRef, virtualizer, smooth, setFollowing],
  );

  const scrollToIndex = useCallback(
    (
      index: number,
      opts?: { smooth?: boolean; align?: "start" | "center" | "end" },
    ) => {
      const el = scrollRef.current;
      if (!el) return;
      virtualizer.scrollToIndex(index, {
        align: opts?.align ?? "start",
        behavior: smooth(opts?.smooth) ? "smooth" : "auto",
      });
    },
    [scrollRef, virtualizer, smooth],
  );

  const isFollowing = useCallback(() => followingRef.current, []);

  const rowObserverRef = useRef<ResizeObserver | null>(null);
  const virtualizerRef = useRef(virtualizer);
  virtualizerRef.current = virtualizer;
  const mountedElementsRef = useRef(new Map<string, HTMLDivElement>());
  const rowRefCallbacksRef = useRef(new Map<string, (el: HTMLDivElement | null) => void>());

  useEffect(() => {
    if (typeof ResizeObserver !== "function") return undefined;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target instanceof HTMLElement) {
          virtualizerRef.current.measureElement(entry.target);
        }
      }
    });
    rowObserverRef.current = ro;
    const mounted = mountedElementsRef.current;
    const callbacks = rowRefCallbacksRef.current;
    for (const el of mounted.values()) {
      ro.observe(el);
    }
    return () => {
      ro.disconnect();
      rowObserverRef.current = null;
      mounted.clear();
      callbacks.clear();
    };
  }, []);

  const getRowMeasureRef = useCallback((rowKey: string) => {
    let cb = rowRefCallbacksRef.current.get(rowKey);
    if (!cb) {
      cb = (el: HTMLDivElement | null) => {
        const prev = mountedElementsRef.current.get(rowKey);
        if (prev && prev !== el) {
          rowObserverRef.current?.unobserve(prev);
          mountedElementsRef.current.delete(rowKey);
        }
        if (el) {
          mountedElementsRef.current.set(rowKey, el);
          virtualizerRef.current.measureElement(el);
          rowObserverRef.current?.observe(el);
        } else {
          rowRefCallbacksRef.current.delete(rowKey);
        }
      };
      rowRefCallbacksRef.current.set(rowKey, cb);
    }
    return cb;
  }, []);

  const handle: VirtualizedHandle = useMemo(
    () => ({ scrollToBottom, scrollToIndex, isFollowing, setFollowing }),
    [scrollToBottom, scrollToIndex, isFollowing, setFollowing],
  );

  useImperativeHandle(handleRef, () => handle, [handle]);

  const containerStyle: CSSProperties = useMemo(
    () => ({
      height: `${totalSize}px`,
      width: "100%",
      position: "relative",
    }),
    [totalSize],
  );

  return (
    <div className="chatview__inner chatview__inner--virtualized" style={containerStyle}>
      {items.map((vi) => {
        const node = timeline[vi.index];
        if (!node) return null;
        return (
          <div
            key={vi.key}
            data-index={vi.index}
            ref={getRowMeasureRef(String(vi.key))}
            data-following={followingRef.current ? "true" : "false"}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${vi.start}px)`,
            }}
          >
            {renderItem({ node, index: vi.index })}
          </div>
        );
      })}
    </div>
  );
});

export type { VirtualizedHandle as VirtualizedHandleType };

export function shouldUseVirtualList(messageCount: number): boolean {
  if (typeof localStorage !== "undefined") {
    try {
      const flag = localStorage.getItem("app.virtual-list");
      if (flag === "1") return true;
      if (flag === "0") return false;
    } catch {
       
    }
  }
  return messageCount >= VIRTUAL_THRESHOLD;
}
