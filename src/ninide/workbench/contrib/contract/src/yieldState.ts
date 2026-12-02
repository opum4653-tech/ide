/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type YieldState = "idle" | "yielding" | "yielded";

export interface SessionYield {
  state: YieldState;
   
  requestedAt?: number;
   
  yieldedAt?: number;
}

export function nextYieldState(from: YieldState, action: "request" | "confirm" | "resume" | "cancel"): YieldState {
  switch (action) {
    case "request":
       
      return from === "idle" ? "yielding" : from;
    case "confirm":
       
      return from === "yielding" ? "yielded" : from;
    case "resume":
    case "cancel":
       
      return "idle";
  }
}

export function createYieldStore(): Record<string, SessionYield> {
  return {};
}

export function requestYield(
  store: Record<string, SessionYield>,
  sessionId: string,
  now: number = Date.now(),
): Record<string, SessionYield> {
  const cur = store[sessionId] ?? { state: "idle" as YieldState };
  const next = nextYieldState(cur.state, "request");
  return { ...store, [sessionId]: { state: next, requestedAt: next === "yielding" ? now : cur.requestedAt } };
}

export function confirmYielded(
  store: Record<string, SessionYield>,
  sessionId: string,
  now: number = Date.now(),
): Record<string, SessionYield> {
  const cur = store[sessionId];
  if (!cur || cur.state !== "yielding") return store;
  return { ...store, [sessionId]: { state: "yielded", requestedAt: cur.requestedAt, yieldedAt: now } };
}

export function clearYield(
  store: Record<string, SessionYield>,
  sessionId: string,
): Record<string, SessionYield> {
  if (!store[sessionId]) return store;
  const next = { ...store };
  delete next[sessionId];
  return next;
}

export function getYieldState(store: Record<string, SessionYield>, sessionId: string): SessionYield {
  return store[sessionId] ?? { state: "idle" };
}

export function isYielding(store: Record<string, SessionYield>, sessionId: string): boolean {
  return getYieldState(store, sessionId).state === "yielding";
}

export function isYielded(store: Record<string, SessionYield>, sessionId: string): boolean {
  return getYieldState(store, sessionId).state === "yielded";
}
