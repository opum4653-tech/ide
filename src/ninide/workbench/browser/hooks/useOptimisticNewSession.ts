/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useRef } from "react";
import { useSessionStore } from "@ninide/ui-state/session-store";
import { useSessionsStore } from "@/stores/sessionsStore";
import { piNewSession } from "@ninide/ui-contract/pi-client";

type Resolver = {
  resolve: (id: string) => void;
  reject: (e: unknown) => void;
};

interface PendingRecord {
   
  nonce: string;
  pendingId: string;
  resolvers: Resolver[];
  promise: Promise<string>;
}

export type EnsureNewSessionFactory = (
  cwd: string,
  modelId?: string,
) => Promise<string>;

export interface OptimisticNewSessionApi {

  ensureNewSession: (cwd: string, modelId?: string) => {
    pendingId: string;
    promise: Promise<string>;
  };

  awaitPendingNewSession: () => Promise<string | null>;

  resolveAlias: (key: string) => string;

  recordAlias: (provisionalKey: string, realId: string) => void;

  hasPending: () => boolean;
}

export function useOptimisticNewSession(
  factory: EnsureNewSessionFactory = piNewSession,
): OptimisticNewSessionApi {
  const pendingNewSessionRef = useRef<PendingRecord | null>(null);
  const draftKeyAliasesRef = useRef<Map<string, string>>(new Map());

  const ensureNewSession = useCallback(
    (cwd: string, modelId?: string) => {
      const pendingId = `__pending_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
      const existing = pendingNewSessionRef.current;

      useSessionsStore.getState().setCurrent(pendingId);
      useSessionStore.getState().setSession(pendingId);

      if (existing) {

        const promise = new Promise<string>((resolve, reject) => {
          existing.resolvers.push({ resolve, reject });
        });
        existing.pendingId = pendingId;
        return { pendingId, promise };
      }

      const resolvers: Resolver[] = [];
      const promise = new Promise<string>((resolve, reject) => {
        resolvers.push({ resolve, reject });
      });
      const record: PendingRecord = {
        nonce: pendingId,
        pendingId,
        resolvers,
        promise,
      };
      pendingNewSessionRef.current = record;
      void factory(cwd, modelId)
        .then((realId) => {
          const current = pendingNewSessionRef.current;
          pendingNewSessionRef.current = null;

          if (current) {
            const waiters = current.resolvers.splice(0);
            for (const r of waiters) r.resolve(realId);
          }
        })
        .catch((e) => {
          const current = pendingNewSessionRef.current;
          pendingNewSessionRef.current = null;
          if (current) {
            const waiters = current.resolvers.splice(0);
            for (const r of waiters) r.reject(e);
          }
        });
      return { pendingId, promise };
    },
    [factory],
  );

  const awaitPendingNewSession = useCallback(async (): Promise<string | null> => {
    const record = pendingNewSessionRef.current;
    if (!record) return null;
    try {
      return await record.promise;
    } catch {
      return null;
    }
  }, []);

  const resolveAlias = useCallback((key: string) => {
    return draftKeyAliasesRef.current.get(key) ?? key;
  }, []);

  const recordAlias = useCallback((provisionalKey: string, realId: string) => {
    draftKeyAliasesRef.current.set(provisionalKey, realId);
  }, []);

  const hasPending = useCallback(() => {
    return pendingNewSessionRef.current !== null;
  }, []);

  return {
    ensureNewSession,
    awaitPendingNewSession,
    resolveAlias,
    recordAlias,
    hasPending,
  };
}
