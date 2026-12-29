/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";

export const COMPOSER_PLACEHOLDERS: readonly string[] = [
  "Describe a task or ask a question",
  "Plan, @ for context, / for commands",
  "Ask about this codebase or attach files with @",
  "Describe a bug to debug or a feature to build",
  "Refactor a file, write tests, or review changes",
  "Explain how a module works or run /commands",
];

export const COMPOSER_PLACEHOLDER_INTERVAL_MS = 6_000;
export const COMPOSER_PLACEHOLDER_FADE_MS = 600;

export interface RotatingComposerPlaceholder {
  text: string;
  visible: boolean;
}

export function nextComposerPlaceholderIndex(current: number, total = COMPOSER_PLACEHOLDERS.length): number {
  if (total <= 1) return 0;
  return (current + 1) % total;
}

export function useRotatingComposerPlaceholder(enabled: boolean): RotatingComposerPlaceholder {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (!enabled || COMPOSER_PLACEHOLDERS.length <= 1) {
      setVisible(true);
      return;
    }
    if (typeof window === "undefined") return;

    let swapTimer: number | undefined;
    const intervalTimer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      setVisible(false);
      swapTimer = window.setTimeout(() => {
        setIndex((prev) => nextComposerPlaceholderIndex(prev));
        setVisible(true);
      }, COMPOSER_PLACEHOLDER_FADE_MS);
    }, COMPOSER_PLACEHOLDER_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalTimer);
      if (swapTimer !== undefined) window.clearTimeout(swapTimer);
    };
  }, [enabled]);

  return {
    text: COMPOSER_PLACEHOLDERS[index] ?? COMPOSER_PLACEHOLDERS[0]!,
    visible,
  };
}
