/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import styles from "../styles/ShortcutHint.module.css";

export type ShortcutPlatform = "mac" | "other";

export interface ShortcutChordSpec {
  keys: string[];
  mac?: string[];
}

export type ShortcutChord = string | ShortcutChordSpec;

const MAC_SYMBOLS: Record<string, string> = {
  mod: "⌘",
  cmd: "⌘",
  command: "⌘",
  meta: "⌘",
  super: "⌘",
  win: "⌘",
  ctrl: "⌃",
  control: "⌃",
  alt: "⌥",
  option: "⌥",
  opt: "⌥",
  shift: "⇧",
  enter: "↵",
  return: "↵",
  esc: "⎋",
  escape: "⎋",
  tab: "⇥",
  backspace: "⌫",
  delete: "⌦",
  del: "⌫",
  space: "␣",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  pageup: "⇞",
  pagedown: "⇟",
  home: "↖",
  end: "↘",
};

const OTHER_LABELS: Record<string, string> = {
  mod: "Ctrl",
  cmd: "Ctrl",
  command: "Ctrl",
  meta: "Ctrl",
  super: "Win",
  win: "Win",
  ctrl: "Ctrl",
  control: "Ctrl",
  alt: "Alt",
  option: "Alt",
  opt: "Alt",
  shift: "Shift",
  enter: "Enter",
  return: "Enter",
  esc: "Esc",
  escape: "Esc",
  tab: "Tab",
  backspace: "Backspace",
  delete: "Del",
  del: "Del",
  space: "Space",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  pageup: "PgUp",
  pagedown: "PgDn",
  home: "Home",
  end: "End",
};

export function detectShortcutPlatform(): ShortcutPlatform {
  if (typeof navigator === "undefined") return "other";
  const probe = `${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`;
  return /Mac|iPhone|iPad|iPod/i.test(probe) ? "mac" : "other";
}

function formatKey(key: string, platform: ShortcutPlatform): string {
  const lower = key.trim().toLowerCase();
  if (!lower) return "";
  const table = platform === "mac" ? MAC_SYMBOLS : OTHER_LABELS;
  const mapped = table[lower];
  if (mapped) return mapped;
  if (/^f\d{1,2}$/.test(lower)) return lower.toUpperCase();
  if (lower.length === 1) return lower.toUpperCase();
   
  return key.trim();
}

export function formatShortcut(
  chord: ShortcutChord,
  platform: ShortcutPlatform = detectShortcutPlatform(),
): string[] {
  const raw =
    typeof chord === "string"
      ? chord.split("+")
      : platform === "mac" && chord.mac && chord.mac.length > 0
        ? chord.mac
        : chord.keys;
  return raw.map((key) => formatKey(String(key), platform)).filter(Boolean);
}

export interface ShortcutHintProps {
  chord: ShortcutChord;
   
  platform?: ShortcutPlatform;
  className?: string;
   
  plain?: boolean;
}

export function ShortcutHint({ chord, platform, className, plain }: ShortcutHintProps) {
  const keys = formatShortcut(chord, platform ?? detectShortcutPlatform());
  if (keys.length === 0) return null;
  const text = keys.join("+");
  return (
    <span
      className={styles.hint + (className ? " " + className : "")}
      data-shortcut={text}
      aria-label={localize("shell.shortcutHint.aria", "Shortcut {0}", keys.join(" "))}
    >
      {keys.map((k, i) =>
        plain ? (
          <span key={`${k}-${i}`} className={styles.plain}>
            {k}
          </span>
        ) : (
          <kbd key={`${k}-${i}`} className={styles.key}>
            {k}
          </kbd>
        ),
      )}
    </span>
  );
}
