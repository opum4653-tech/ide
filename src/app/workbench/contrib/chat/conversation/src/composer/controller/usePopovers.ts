/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { useAgentRuntimeConfig, type AppWorkspaceHit } from "@app/contract/ninsorAgentClient";

type WorkspaceHit = AppWorkspaceHit;

export interface UsePopoversArgs {
  ref: { current: HTMLElement | null };
   
  text: string;
  cursorPos: number;
  apiReady: boolean;
  streaming: boolean;
  disabled?: boolean;
   
  updateText: (next: string | ((prev: string) => string)) => void;
   
  setCursorPos: Dispatch<SetStateAction<number>>;
}

export interface UsePopoversResult {
   
  mention: { start: number; query: string } | null;
  setMention: Dispatch<SetStateAction<{ start: number; query: string } | null>>;
  mentionKeyDownRef: MutableRefObject<((e: KeyboardEvent) => void) | null>;
  anchorRect: DOMRect | null;
   
  handleMentionSelect: (hit: WorkspaceHit) => void;
   
  handleSlashPick: (command: string) => void;
   
  slashVisible: boolean;
}

export function usePopovers(args: UsePopoversArgs): UsePopoversResult {
  const { ref, text, cursorPos, apiReady, streaming, disabled, updateText, setCursorPos } = args;

  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const mentionRef = useRef(mention);
  useEffect(() => {
    mentionRef.current = mention;
  }, [mention]);

  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const anchorRectRef = useRef<DOMRect | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const anchorEl = (el.closest(".wb-composer") as HTMLElement | null) ?? el;
    const measure = () => {
      const r = anchorEl.getBoundingClientRect();
      if (
        !anchorRectRef.current ||
        Math.abs(r.top - anchorRectRef.current.top) > 0.5 ||
        Math.abs(r.left - anchorRectRef.current.left) > 0.5 ||
        Math.abs(r.width - anchorRectRef.current.width) > 0.5
      ) {
        anchorRectRef.current = r;
        setAnchorRect(r);
      }
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) ro.observe(anchorEl);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      if (ro) ro.disconnect();
    };
  }, [text, cursorPos, disabled]);

  const mentionKeyDownRef = useRef<((e: KeyboardEvent) => void) | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!mentionRef.current) return;
      mentionKeyDownRef.current?.(e);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const autocompleteEnabled = useAgentRuntimeConfig().agentAutocomplete;
  const wordBeforeCursor = (() => {
    const before = text.slice(0, cursorPos);
    const m = before.match(/\/[\w-]*$/);
    return m ? m[0] : "";
  })();
  const slashVisible = autocompleteEnabled && wordBeforeCursor.length > 0 && apiReady && !streaming;

  useEffect(() => {
    if (!autocompleteEnabled || !apiReady || streaming) {
      if (mention) setMention(null);
      return;
    }
    const before = text.slice(0, cursorPos);
    const m = before.match(/(^|\s)@([\w./\\:-]*)$/);
    if (m) {
      const query = m[2];
      const at = before.lastIndexOf("@", cursorPos);
      setMention({ start: at, query });
    } else {
      if (mention) setMention(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, cursorPos, apiReady, streaming, autocompleteEnabled]);

  const handleMentionSelect = useCallback(
    (hit: WorkspaceHit) => {
      if (!mention) return;
      const before = text.slice(0, mention.start);
      const after = text.slice(cursorPos);
      const isPrefixDrill = hit.path.endsWith(":");
      const inserted = isPrefixDrill ? `@${hit.path}` : `@${hit.path} `;
      const next = before + inserted + after;
      updateText(next);
      const newCursor = before.length + inserted.length;
      setCursorPos(newCursor);
      if (!isPrefixDrill) setMention(null);
      requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        el.focus();
        if (el instanceof HTMLTextAreaElement) {
          el.selectionStart = el.selectionEnd = newCursor;
        }
      });
    },
    [mention, text, cursorPos, updateText, setCursorPos],
  );

  const handleSlashPick = (command: string) => {
    const before = text.slice(0, cursorPos);
    const after = text.slice(cursorPos);
    const newBefore = before.replace(/\/[\w-]*$/, command + " ");
    const next = newBefore + after;
    updateText(next);
    const newPos = newBefore.length;
    setCursorPos(newPos);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      if (el instanceof HTMLTextAreaElement) {
        el.selectionStart = el.selectionEnd = newPos;
      }
    });
  };

  return {
    mention,
    setMention,
    mentionKeyDownRef,
    anchorRect,
    handleMentionSelect,
    handleSlashPick,
    slashVisible,
  };
}
