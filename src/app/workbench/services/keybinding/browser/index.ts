/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useSyncExternalStore } from "react";
import { globalKeybindingDispatcher } from "./keybindingDispatcher";
import {
  workbenchKeybindingService,
  type KeybindingCommandHandler,
  type KeybindingConflict,
  type KeybindingEntryView,
  type UserKeybindingRule,
} from "../common/keybindingStore";

export type {
  KeybindingCommandHandler,
  KeybindingConflict,
  KeybindingEntryView,
  UserKeybindingRule,
};

export type {
  KeybindingCategory,
  KeybindingCommandDescriptor,
} from "../common/keybindingCatalog";

export {
  describeDynamicModelCommand,
  getModelCommandId,
  parseModelCommandId,
  WORKBENCH_COMMAND_CATALOG,
} from "../common/keybindingCatalog";

export {
  chordFromKeyboardEvent,
  formatChordsUiLabel,
  formatChordsUserSettings,
  formatUserKeybindingForUi,
  matchesShortcutQuery,
  parseUserKeybinding,
} from "../common/keybindingIo";

export { workbenchKeybindingService, globalKeybindingDispatcher };

export function useKeybindingLabel(commandId: string): string | undefined {
  return useSyncExternalStore(
    (onStoreChange) => workbenchKeybindingService.subscribe(onStoreChange),
    () => workbenchKeybindingService.lookupShortcutLabel(commandId),
    () => workbenchKeybindingService.lookupShortcutLabel(commandId),
  );
}

export function useKeybindingUserKey(commandId: string): string | undefined {
  return useSyncExternalStore(
    (onStoreChange) => workbenchKeybindingService.subscribe(onStoreChange),
    () => workbenchKeybindingService.lookupUserKey(commandId),
    () => workbenchKeybindingService.lookupUserKey(commandId),
  );
}

export function useKeybindingEntries(): KeybindingEntryView[] {
  return useSyncExternalStore(
    (onStoreChange) => workbenchKeybindingService.subscribe(onStoreChange),
    () => workbenchKeybindingService.getEntries(),
    () => workbenchKeybindingService.getEntries(),
  );
}

export function useRecordingCommandId(): string | null {
  return useSyncExternalStore(
    (onStoreChange) => workbenchKeybindingService.subscribe(onStoreChange),
    () => workbenchKeybindingService.getRecordingCommandId(),
    () => null,
  );
}

export function useCommandHandler(
  commandId: string,
  handler: KeybindingCommandHandler | undefined,
  when?: () => boolean,
): void {
  const handlerRef = useRef(handler);
  const whenRef = useRef(when);
  handlerRef.current = handler;
  whenRef.current = when;

  useEffect(() => {
    if (!handler) return;
    return workbenchKeybindingService.registerHandler(
      commandId,
      () => handlerRef.current?.(),
      () => (whenRef.current ? whenRef.current() : true),
    );
  }, [commandId, Boolean(handler)]);
}

export function installGlobalKeybindingDispatcher(): () => void {
  return globalKeybindingDispatcher.acquire();
}
