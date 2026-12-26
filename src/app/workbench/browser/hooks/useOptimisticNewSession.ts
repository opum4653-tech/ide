/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useRef } from "react";
import { useSessionStore } from "@app/state/sessionStore";
import { useSessionsStore } from "@/stores/sessionsStore";
import { ninsorAgentNewSession } from "@app/contract/ninsorAgentClient";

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
  ensureNewSession: (
    cwd: string,
    modelId?: string,
    ownerKey?: string,
  ) => {
    pendingId: string;
    promise: Promise<string>;
  };

  awaitPendingNewSession: (ownerKey?: string) => Promise<string | null>;

  resolveAlias: (key: string) => string;

  recordAlias: (provisionalKey: string, realId: string) => void;

  hasPending: (ownerKey?: string) => boolean;
}

const DEFAULT_OWNER_KEY = "default";

export function useOptimisticNewSession(
  factory: EnsureNewSessionFactory = ninsorAgentNewSession,
): OptimisticNewSessionApi {
  const pendingByOwnerRef = useRef<Map<string, PendingRecord>>(new Map());
  const draftKeyAliasesRef = useRef<Map<string, string>>(new Map());

  const ensureNewSession = useCallback(
    (cwd: string, modelId?: string, ownerKey = DEFAULT_OWNER_KEY) => {
      const pendingId = `__pending_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
      const existing = pendingByOwnerRef.current.get(ownerKey);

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
      pendingByOwnerRef.current.set(ownerKey, record);
      void factory(cwd, modelId)
        .then((realId) => {
          const current = pendingByOwnerRef.current.get(ownerKey);
          if (current === record) {
            pendingByOwnerRef.current.delete(ownerKey);
          }
          const waiters = record.resolvers.splice(0);
          for (const r of waiters) r.resolve(realId);
        })
        .catch((e) => {
          const current = pendingByOwnerRef.current.get(ownerKey);
          if (current === record) {
            pendingByOwnerRef.current.delete(ownerKey);
          }
          const waiters = record.resolvers.splice(0);
          for (const r of waiters) r.reject(e);
        });
      return { pendingId, promise };
    },
    [factory],
  );

  const awaitPendingNewSession = useCallback(
    async (ownerKey = DEFAULT_OWNER_KEY): Promise<string | null> => {
      const record =
        pendingByOwnerRef.current.get(ownerKey) ??
        pendingByOwnerRef.current.get(DEFAULT_OWNER_KEY);
      if (!record) return null;
      try {
        return await record.promise;
      } catch {
        return null;
      }
    },
    [],
  );

  const resolveAlias = useCallback((key: string) => {
    return draftKeyAliasesRef.current.get(key) ?? key;
  }, []);

  const recordAlias = useCallback((provisionalKey: string, realId: string) => {
    draftKeyAliasesRef.current.set(provisionalKey, realId);
  }, []);

  const hasPending = useCallback((ownerKey?: string) => {
    if (ownerKey !== undefined) {
      return pendingByOwnerRef.current.has(ownerKey);
    }
    return pendingByOwnerRef.current.size > 0;
  }, []);

  return {
    ensureNewSession,
    awaitPendingNewSession,
    resolveAlias,
    recordAlias,
    hasPending,
  };
}
