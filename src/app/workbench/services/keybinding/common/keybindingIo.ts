/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's keybinding parser and IO utilities using bundled monaco-editor primitives.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root for license information.
 *--------------------------------------------------------------------------------------------*/

import { StandardKeyboardEvent } from "monaco-editor/esm/vs/base/browser/keyboardEvent";
import { matchesContiguousSubString, matchesPrefix, matchesWords, or } from "monaco-editor/esm/vs/base/common/filters";
import { KeyCodeChord, Keybinding } from "monaco-editor/esm/vs/base/common/keybindings";
import { KeyCodeUtils } from "monaco-editor/esm/vs/base/common/keyCodes";
import { OS, OperatingSystem } from "monaco-editor/esm/vs/base/common/platform";
import { KeyCode } from "monaco-editor/esm/vs/editor/common/standalone/standaloneEnums";
import { USLayoutResolvedKeybinding } from "monaco-editor/esm/vs/platform/keybinding/common/usLayoutResolvedKeybinding";

const KEY_ALIASES: Record<string, string> = {
  esc: "escape",
  return: "enter",
  del: "delete",
  ins: "insert",
  up: "uparrow",
  down: "downarrow",
  left: "leftarrow",
  right: "rightarrow",
  pgup: "pageup",
  pgdn: "pagedown",
  plus: "+",
  comma: ",",
  period: ".",
  dot: ".",
  slash: "/",
  backslash: "\\",
  backtick: "`",
  backquote: "`",
};

const searchFilter = or(matchesPrefix, matchesContiguousSubString, matchesWords);

function parseSingleChordString(raw: string, os: OperatingSystem): KeyCodeChord | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let ctrlKey = false;
  let shiftKey = false;
  let altKey = false;
  let metaKey = false;
  let remainder = trimmed;

  const consumePlus = (): string => {
    const parts: string[] = [];
    let current = "";
    for (let i = 0; i < remainder.length; i++) {
      const ch = remainder[i]!;
      if (ch === "+" && current.length > 0) {
        parts.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    if (current.length > 0) parts.push(current);
    return parts.join("\0");
  };

  const tokens = consumePlus()
    .split("\0")
    .map((part) => part.trim())
    .filter(Boolean);

  if (tokens.length === 0) return null;

  let keyPart = "";
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const lower = token.toLowerCase();
    const isLast = i === tokens.length - 1;
    if (!isLast || ["ctrl", "control", "shift", "alt", "option", "opt", "meta", "cmd", "command", "win", "windows", "super", "mod"].includes(lower)) {
      if (lower === "ctrl" || lower === "control") {
        ctrlKey = true;
        continue;
      }
      if (lower === "shift") {
        shiftKey = true;
        continue;
      }
      if (lower === "alt" || lower === "option" || lower === "opt") {
        altKey = true;
        continue;
      }
      if (lower === "cmd" || lower === "command" || lower === "meta" || lower === "win" || lower === "windows" || lower === "super") {
        metaKey = true;
        continue;
      }
      if (lower === "mod") {
        if (os === 2) metaKey = true;
        else ctrlKey = true;
        continue;
      }
    }
    keyPart = token;
  }

  if (!keyPart) return null;
  const normalized = KEY_ALIASES[keyPart.toLowerCase()] ?? keyPart;
  let keyCode = KeyCodeUtils.fromUserSettings(normalized);
  if (keyCode === KeyCode.Unknown) {
    keyCode = KeyCodeUtils.fromString(normalized);
  }
  if (keyCode === KeyCode.Unknown) {
    return null;
  }

  return new KeyCodeChord(ctrlKey, shiftKey, altKey, metaKey, keyCode);
}

/**
 * Parses a VS Code keybinding specification string (including two-chord sequences
 * like `"ctrl+k ctrl+o"`) using Monaco's official KeyCodeUtils and KeyCodeChord.
 */
export function parseUserKeybinding(spec: string, os: OperatingSystem = OS): Keybinding | null {
  const parts = spec
    .trim()
    .split(/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  const chords: KeyCodeChord[] = [];
  for (const part of parts) {
    const parsed = parseSingleChordString(part, os);
    if (!parsed) return null;
    chords.push(parsed);
  }
  return new Keybinding(chords);
}

/**
 * Extracts a single non-modifier chord from a DOM KeyboardEvent via VS Code's
 * official StandardKeyboardEvent normalizer.
 */
export function chordFromKeyboardEvent(event: KeyboardEvent): KeyCodeChord | null {
  const standard = new StandardKeyboardEvent(event);
  let chord = standard.toKeyCodeChord();
  if (chord.keyCode === KeyCode.Unknown && event.key) {
    const normalized = KEY_ALIASES[event.key.toLowerCase()] ?? event.key;
    let fallbackCode = KeyCodeUtils.fromUserSettings(normalized);
    if (fallbackCode === KeyCode.Unknown) {
      fallbackCode = KeyCodeUtils.fromString(normalized);
    }
    if (fallbackCode !== KeyCode.Unknown) {
      chord = new KeyCodeChord(event.ctrlKey, event.shiftKey, event.altKey, event.metaKey, fallbackCode);
    }
  }
  if (chord.keyCode === KeyCode.Unknown || chord.isModifierKey() || chord.isDuplicateModifierCase()) {
    return null;
  }
  return chord;
}

export function resolveChords(chords: readonly KeyCodeChord[], os: OperatingSystem = OS): USLayoutResolvedKeybinding | null {
  if (chords.length === 0) return null;
  return new USLayoutResolvedKeybinding([...chords], os);
}

export function formatChordsUiLabel(chords: readonly KeyCodeChord[], os: OperatingSystem = OS): string {
  const resolved = resolveChords(chords, os);
  return resolved?.getLabel() ?? "";
}

export function formatChordsUserSettings(chords: readonly KeyCodeChord[], os: OperatingSystem = OS): string {
  const resolved = resolveChords(chords, os);
  return resolved?.getUserSettingsLabel() ?? "";
}

export function formatUserKeybindingForUi(spec: string, os: OperatingSystem = OS): string {
  const kb = parseUserKeybinding(spec, os);
  if (!kb) return spec;
  return formatChordsUiLabel(kb.chords, os);
}

export function matchesShortcutQuery(
  query: string,
  entry: {
    commandId: string;
    title: string;
    category: string;
    label: string;
    description: string;
    keywords: string;
    source: "default" | "user" | "unbound" | "builtin";
  },
): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;

  const parts = trimmed.split(/\s+/).filter(Boolean);
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === "@source:user") {
      if (entry.source !== "user") return false;
      continue;
    }
    if (lower === "@source:default" || lower === "@source:system") {
      if (entry.source !== "default" && entry.source !== "builtin") return false;
      continue;
    }
    if (lower === "@unbound") {
      if (entry.label.trim().length > 0 && entry.source !== "unbound") return false;
      continue;
    }
    const candidates = [
      entry.title,
      entry.category,
      entry.commandId,
      entry.label,
      entry.description,
      entry.keywords,
    ];
    const matched = candidates.some((candidate) => Boolean(candidate && searchFilter(part, candidate)));
    if (!matched) return false;
  }
  return true;
}
