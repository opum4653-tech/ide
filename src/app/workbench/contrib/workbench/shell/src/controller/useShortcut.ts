/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo } from "react";
import { workbenchKeybindingService } from "@app/keybinding";

export interface ShortcutOptions {
   
  mod?: boolean;
   
  shift?: boolean;
   
  alt?: boolean;
   
  key: string;
   
  when?: () => boolean;
   
  preventDefault?: boolean;
}

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function isMacMod(e: KeyboardEvent): boolean {
  return IS_MAC ? e.metaKey : e.ctrlKey;
}

export function useShortcut(
  options: ShortcutOptions,
  callback: (e: KeyboardEvent) => void
): void {
  const serialized = useMemo(
    () =>
      JSON.stringify({
        mod: options.mod ?? false,
        shift: options.shift ?? false,
        alt: options.alt ?? false,
        key: options.key.toLowerCase(),
      }),
    [options.mod, options.shift, options.alt, options.key]
  );

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (workbenchKeybindingService.isRecording()) return;
      if (options.mod && !isMacMod(e)) return;
      if (options.shift && !e.shiftKey) return;
      if (options.alt && !e.altKey) return;
      if (e.key.toLowerCase() !== options.key.toLowerCase()) return;
      if (options.when && !options.when()) return;
      if (options.preventDefault ?? true) e.preventDefault();
      callback(e);
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [serialized, callback, options]);
}
