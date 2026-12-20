/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import debounce from "lodash/debounce";
import { useSessionsStore } from "./sessionsStore";

const STORAGE_KEY = "app.drafts.v1";
const WRITE_DEBOUNCE_MS = 250;
const MAX_ENTRIES = 200;
const MAX_VALUE_BYTES = 64 * 1024;

function readStored(): Record<string, string> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

function writeStored(drafts: Record<string, string>): void {
  if (typeof localStorage === "undefined") return;
  try {

    const keys = Object.keys(drafts);
    let toPersist: Record<string, string> = drafts;
    if (keys.length > MAX_ENTRIES) {
      toPersist = {};
      for (const k of keys.slice(-MAX_ENTRIES)) toPersist[k] = drafts[k];
    }
     
    for (const k of Object.keys(toPersist)) {
      if (typeof toPersist[k] !== "string") {
        delete toPersist[k];
        continue;
      }
      if (toPersist[k].length > MAX_VALUE_BYTES) {
        delete toPersist[k];
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toPersist));
  } catch (error) {

    if (typeof console !== "undefined") {
      console.warn("[app] failed to persist drafts", error);
    }
  }
}

let lastDraftsSnapshot: Record<string, string> | null = null;
let lastSerialized: string | null = null;

const flushWriteDebounced = debounce((drafts: Record<string, string>) => {
  const serialized = JSON.stringify(drafts);
  if (serialized === lastSerialized) return;
  lastSerialized = serialized;
  writeStored(drafts);
}, WRITE_DEBOUNCE_MS);

function scheduleWrite(drafts: Record<string, string>): void {
  if (typeof localStorage === "undefined") return;
  lastDraftsSnapshot = drafts;
  flushWriteDebounced(drafts);
}

let unsubscribe: (() => void) | null = null;
let booted = false;

let unloadFlush: (() => void) | null = null;

let lastDraftsRef: Record<string, string> | null = null;

export function bootDraftsPersistence(): () => void {
  if (booted) {
    return unsubscribe ?? (() => {});
  }
  booted = true;
  const stored = readStored();
  if (Object.keys(stored).length > 0) {
    useSessionsStore.setState((state) => {

      const drafts = { ...state.drafts, ...stored };
      return { drafts };
    });
  }
  unsubscribe = useSessionsStore.subscribe((state) => {

    if (state.drafts === lastDraftsRef) return;
    lastDraftsRef = state.drafts;
    scheduleWrite(state.drafts);
  });

  scheduleWrite(useSessionsStore.getState().drafts);

  if (typeof window !== "undefined") {
    unloadFlush = () => {
      flushWriteDebounced.flush();
      if (lastDraftsSnapshot) {
        writeStored(lastDraftsSnapshot);
      }
    };
    window.addEventListener("beforeunload", unloadFlush);
    window.addEventListener("pagehide", unloadFlush);
  }
  return () => {
    flushWriteDebounced.cancel();
    unsubscribe?.();
    unsubscribe = null;
    if (typeof window !== "undefined" && unloadFlush) {
      window.removeEventListener("beforeunload", unloadFlush);
      window.removeEventListener("pagehide", unloadFlush);
      unloadFlush = null;
    }
    booted = false;
  };
}

export function __resetDraftsPersistenceForTests(): void {
  flushWriteDebounced.cancel();
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(STORAGE_KEY);
  }
  lastDraftsSnapshot = null;
  lastSerialized = null;
  if (unsubscribe) {
    try { unsubscribe(); } catch {}
    unsubscribe = null;
  }
  booted = false;
}
