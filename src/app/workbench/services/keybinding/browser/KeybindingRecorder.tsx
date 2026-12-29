/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  React DefineKeybindingWidget mirroring VS Code's keybindingWidgets.ts with official Thinking shimmer.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCodeChord } from "monaco-editor/esm/vs/base/common/keybindings";
import { KeyCode } from "monaco-editor/esm/vs/editor/common/standalone/standaloneEnums";
import { OS } from "monaco-editor/esm/vs/base/common/platform";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import { localize } from "@app/nls";
import { chordFromKeyboardEvent, formatChordsUiLabel } from "../common/keybindingIo";
import { workbenchKeybindingService } from "../common/keybindingStore";

export interface KeybindingRecorderProps {
  commandId: string;
  commandTitle: string;
  compact?: boolean;
  onSaved?: () => void;
  onCancel: () => void;
}

export function KeybindingRecorder({
  commandId,
  commandTitle,
  compact = false,
  onSaved,
  onCancel,
}: KeybindingRecorderProps) {
  const [chords, setChords] = useState<KeyCodeChord[]>([]);
  const [heldModifierLabel, setHeldModifierLabel] = useState<string>("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const chordsRef = useRef<KeyCodeChord[]>([]);
  chordsRef.current = chords;

  const commit = useCallback(
    (nextChords: readonly KeyCodeChord[]) => {
      if (nextChords.length === 0) {
        onCancel();
        return;
      }
      workbenchKeybindingService.setUserKeybinding(commandId, nextChords);
      workbenchKeybindingService.endRecording(commandId);
      onSaved?.();
    },
    [commandId, onCancel, onSaved],
  );

  const cancel = useCallback(() => {
    workbenchKeybindingService.endRecording(commandId);
    onCancel();
  }, [commandId, onCancel]);

  const unbind = useCallback(() => {
    workbenchKeybindingService.removeKeybinding(commandId);
    workbenchKeybindingService.endRecording(commandId);
    onSaved?.();
  }, [commandId, onSaved]);

  useEffect(() => {
    workbenchKeybindingService.beginRecording(commandId);
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      workbenchKeybindingService.endRecording(commandId);
    };
  }, [commandId]);

  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();

      const hasModifier = event.ctrlKey || event.shiftKey || event.altKey || event.metaKey;
      if (!hasModifier && (event.key === "Escape" || event.keyCode === KeyCode.Escape)) {
        cancel();
        return;
      }
      if (!hasModifier && (event.key === "Enter" || event.keyCode === KeyCode.Enter)) {
        commit(chordsRef.current);
        return;
      }
      if (!hasModifier && (event.key === "Backspace" || event.keyCode === KeyCode.Backspace) && chordsRef.current.length > 0) {
        setChords([]);
        setHeldModifierLabel("");
        return;
      }

      const nextChord = chordFromKeyboardEvent(event);
      if (!nextChord) {
        const mods: string[] = [];
        if (event.ctrlKey) mods.push(OS === 2 ? "⌃" : "Ctrl");
        if (event.shiftKey) mods.push(OS === 2 ? "⇧" : "Shift");
        if (event.altKey) mods.push(OS === 2 ? "⌥" : "Alt");
        if (event.metaKey) mods.push(OS === 2 ? "⌘" : "Win");
        setHeldModifierLabel(mods.join("+"));
        return;
      }

      setHeldModifierLabel("");
      setChords((prev) => (prev.length >= 2 ? [nextChord] : [...prev, nextChord]));
    };

    const onWindowKeyUp = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey) {
        setHeldModifierLabel("");
      }
    };

    const onPointerDownOutside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && containerRef.current?.contains(target)) {
        return;
      }
      cancel();
    };

    window.addEventListener("keydown", onWindowKeyDown, true);
    window.addEventListener("keyup", onWindowKeyUp, true);
    document.addEventListener("pointerdown", onPointerDownOutside, true);
    return () => {
      window.removeEventListener("keydown", onWindowKeyDown, true);
      window.removeEventListener("keyup", onWindowKeyUp, true);
      document.removeEventListener("pointerdown", onPointerDownOutside, true);
    };
  }, [cancel, commit]);

  const previewLabel = useMemo(() => {
    if (chords.length > 0) {
      const base = formatChordsUiLabel(chords, OS);
      return chords.length === 1 && heldModifierLabel
        ? `${base} ${heldModifierLabel}+…`
        : base;
    }
    if (heldModifierLabel) {
      return `${heldModifierLabel}+…`;
    }
    return compact
      ? localize("keybinding.record.promptCompact", "Press keys…")
      : localize("keybinding.record.promptFull", "Press desired key combination, then Enter…");
  }, [chords, heldModifierLabel, compact]);

  const conflicts = useMemo(
    () => (chords.length > 0 ? workbenchKeybindingService.findConflicts(chords, commandId) : []),
    [chords, commandId],
  );

  const hintText = useMemo(() => {
    if (conflicts.length > 0) {
      const first = conflicts[0]!;
      const extra = conflicts.length > 1 ? ` (+${conflicts.length - 1})` : "";
      return localize(
        "keybinding.record.conflictHint",
        "Used by {0}{1} · Enter overrides",
        first.title,
        extra,
      );
    }
    if (chords.length > 0) {
      return compact
        ? localize("keybinding.record.confirmCompact", "Enter save · 2nd key chord · Esc cancel")
        : localize("keybinding.record.confirmFull", "Press Enter to save, add a 2nd chord key, or Esc to cancel");
    }
    return compact
      ? localize("keybinding.record.idleCompact", "Esc cancel")
      : localize("keybinding.record.idleFull", "Press keys · Esc cancel · Unbind to clear");
  }, [conflicts, chords.length, compact]);

  return (
    <div
      ref={containerRef}
      className={
        "wb-keybinding-recorder" +
        (compact ? " wb-keybinding-recorder--compact" : "") +
        (conflicts.length > 0 ? " wb-keybinding-recorder--conflict" : "")
      }
      data-testid={`keybinding-recorder-${commandId}`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="wb-keybinding-recorder__bar">
        <div
          className="wb-keybinding-recorder__capture"
          onClick={() => inputRef.current?.focus({ preventScroll: true })}
        >
          <input
            ref={inputRef}
            type="text"
            readOnly
            value=""
            aria-label={localize("keybinding.record.aria", "Record keyboard shortcut for {0}", commandTitle)}
            className="wb-keybinding-recorder__input"
            data-testid="keybinding-recorder-input"
            onChange={() => undefined}
          />
          <span
            className="wb-keybinding-recorder__shimmer ob-shining-text"
            data-testid="keybinding-recorder-preview"
          >
            {previewLabel}
          </span>
        </div>

        <div className="wb-keybinding-recorder__actions">
          {chords.length > 0 && (
            <button
              type="button"
              className="wb-keybinding-recorder__btn wb-keybinding-recorder__btn--confirm"
              title={localize("keybinding.record.saveTitle", "Save shortcut (Enter)")}
              aria-label={localize("keybinding.record.saveAria", "Save shortcut")}
              data-testid="keybinding-recorder-save"
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                commit(chords);
              }}
            >
              <Check size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="wb-keybinding-recorder__btn"
            title={localize("keybinding.record.unbindTitle", "Clear shortcut (Unbind)")}
            aria-label={localize("keybinding.record.unbindAria", "Clear shortcut")}
            data-testid="keybinding-recorder-unbind"
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              unbind();
            }}
          >
            <RotateCcw size={11} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="wb-keybinding-recorder__btn"
            title={localize("keybinding.record.cancelTitle", "Cancel (Esc)")}
            aria-label={localize("keybinding.record.cancelAria", "Cancel recording")}
            data-testid="keybinding-recorder-cancel"
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              cancel();
            }}
          >
            <X size={12} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        className={
          "wb-keybinding-recorder__hint" +
          (conflicts.length > 0 ? " wb-keybinding-recorder__hint--conflict" : "")
        }
        data-testid="keybinding-recorder-hint"
      >
        {hintText}
      </div>
    </div>
  );
}
