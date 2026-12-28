/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState, type RefObject } from "react";

const DEFAULT_FALLBACK_AVAILABLE_PX = 320;
const COLLISION_SAFETY_GAP_PX = 18;
const SINGLE_LINE_SCROLL_HEIGHT_LIMIT_PX = 38;

let measureCanvasCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCanvasCtx !== undefined) return measureCanvasCtx;
  if (typeof document === "undefined") {
    measureCanvasCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    measureCanvasCtx = canvas.getContext("2d");
  } catch {
    measureCanvasCtx = null;
  }
  return measureCanvasCtx;
}

export function measureComposerTextWidthPx(text: string, textarea: HTMLTextAreaElement | null): number {
  if (!text) return 0;
  const longestLine = text.split(/\r?\n/).reduce((longest, line) => (line.length > longest.length ? line : longest), "");
  if (!longestLine) return 0;

  const ctx = getMeasureContext();
  if (ctx && textarea && typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    try {
      const style = window.getComputedStyle(textarea);
      if (style.font) {
        ctx.font = style.font;
      } else if (style.fontSize) {
        ctx.font = `${style.fontWeight || "400"} ${style.fontSize} ${style.fontFamily || "system-ui"}`;
      }
      const width = ctx.measureText(longestLine).width;
      if (Number.isFinite(width) && width > 0) return width;
    } catch {
      // Fall back to deterministic font-size character estimation
    }
  }

  // Deterministic character-width estimation (supports wide glyphs like 'm'/'W' cleanly in JSDOM/headless environments)
  let estimated = 0;
  for (let i = 0; i < longestLine.length; i++) {
    const ch = longestLine[i]!;
    estimated += ch === "m" || ch === "w" || ch === "M" || ch === "W" ? 11.2 : 8.2;
  }
  return estimated;
}

export function shouldHideComposerSend(params: {
  streaming: boolean;
  text: string;
  attachmentCount: number;
  imageCount?: number;
  hasSceneTag?: boolean;
}): boolean {
  if (params.streaming) return false;
  return (
    params.text.trim() === "" &&
    params.attachmentCount === 0 &&
    (params.imageCount ?? 0) === 0 &&
    !params.hasSceneTag
  );
}

export function isComposerCompletelyClear(params: {
  text: string;
  attachmentCount: number;
  imageCount?: number;
  hasSceneTag?: boolean;
}): boolean {
  return (
    params.text.length === 0 &&
    params.attachmentCount === 0 &&
    (params.imageCount ?? 0) === 0 &&
    !params.hasSceneTag
  );
}

export interface AdaptiveComposerParams {
  text: string;
  attachmentCount: number;
  imageCount: number;
  hasSceneTag: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  containerRef: RefObject<HTMLElement | null>;
}

/**
 * Gemini-style adaptive single-line capsule + sticky hysteresis state machine:
 * - Starts unlatched (`false`): 1-row horizontal pill.
 * - Latches to 2-row stacked (`true`) when text approaches/collides with right controls, wraps, contains newlines, or has attachments/scene tags.
 * - Stays latched (`true`) even when text is deleted back down to a single character.
 * - Unlatches back to 1-row capsule (`false`) ONLY when 100% cleared.
 */
export function useAdaptiveComposerLayout({
  text,
  attachmentCount,
  imageCount,
  hasSceneTag,
  textareaRef,
  containerRef,
}: AdaptiveComposerParams): {
  isLayoutLatched: boolean;
  shouldHideSend: boolean;
} {
  const [isLayoutLatched, setIsLayoutLatched] = useState(false);

  useEffect(() => {
    const evaluate = () => {
      if (isComposerCompletelyClear({ text, attachmentCount, imageCount, hasSceneTag })) {
        setIsLayoutLatched(false);
        return;
      }

      if (isLayoutLatched) return;

      if (text.includes("\n") || attachmentCount > 0 || imageCount > 0 || hasSceneTag) {
        setIsLayoutLatched(true);
        return;
      }

      const textarea = textareaRef.current;
      const measuredPx = measureComposerTextWidthPx(text, textarea);
      const clientWidth = textarea?.clientWidth ?? 0;
      const availablePx =
        clientWidth > 0 ? Math.max(80, clientWidth - COLLISION_SAFETY_GAP_PX) : DEFAULT_FALLBACK_AVAILABLE_PX;

      const wrappedHeight = textarea ? textarea.scrollHeight > SINGLE_LINE_SCROLL_HEIGHT_LIMIT_PX && clientWidth > 0 : false;
      if (measuredPx >= availablePx || wrappedHeight) {
        setIsLayoutLatched(true);
      }
    };

    evaluate();

    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => evaluate());
    ro.observe(container);
    return () => ro.disconnect();
  }, [text, attachmentCount, imageCount, hasSceneTag, isLayoutLatched, textareaRef, containerRef]);

  return {
    isLayoutLatched,
    shouldHideSend: shouldHideComposerSend({
      streaming: false,
      text,
      attachmentCount,
      imageCount,
      hasSceneTag,
    }),
  };
}
