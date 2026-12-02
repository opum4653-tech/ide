/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";

import {
  agentApproveNeedsReview,
  agentNeedsReviewState,
  agentOnPluginEvent,
  agentPluginEvents,
  agentRejectNeedsReview,
  type NeedsReviewPendingEntry,
  type NeedsReviewStateSummary,
  type NinIDEPluginEvent,
} from "../lib/agent/piClient";

export interface UseExtensionNeedsReviewApprovalResult extends NeedsReviewStateSummary {
  approve: (id: string) => Promise<void>;
  reject: (id: string) => Promise<void>;
}

const EMPTY_SUMMARY: NeedsReviewStateSummary = Object.freeze({
  pending: [] as NeedsReviewPendingEntry[],
  pendingCount: 0,
  approvedCount: 0,
  rejectedCount: 0,
});

function isPendingEvent(event: NinIDEPluginEvent): event is NinIDEPluginEvent & { payload: NeedsReviewStateSummary } {
  if (event.type !== "pi/extension-needs-review-pending") return false;
  const payload = event.payload;
  if (!payload || typeof payload !== "object") return false;
  return typeof (payload as { pendingCount?: unknown }).pendingCount === "number";
}

export function useExtensionNeedsReviewApproval(): UseExtensionNeedsReviewApprovalResult {
  const [summary, setSummary] = useState<NeedsReviewStateSummary>(() => ({ ...EMPTY_SUMMARY }));
  const latestRef = useRef<NeedsReviewStateSummary>(summary);
  latestRef.current = summary;

  const applySummary = useCallback((next: NeedsReviewStateSummary) => {
    setSummary({
      pending: [...next.pending],
      pendingCount: next.pendingCount,
      approvedCount: next.approvedCount,
      rejectedCount: next.rejectedCount,
    });
  }, []);

  const userTouchedRef = useRef(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    let sawAnyEvent = false;

    (async () => {
      try {
        const dispose = await agentOnPluginEvent((event: NinIDEPluginEvent) => {
          if (isPendingEvent(event)) {
            sawAnyEvent = true;
            applySummary(event.payload);
          }
        });
        if (cancelled) {
          dispose();
          return;
        }
        unlisten = dispose;
      } catch {
        return;
      }

      try {
        const cached = await agentPluginEvents();
        if (cancelled) return;
        for (const event of cached) {
          if (isPendingEvent(event)) {
            sawAnyEvent = true;
            applySummary(event.payload);
          }
        }
      } catch {

      }

      if (sawAnyEvent || userTouchedRef.current) return;
      try {
        const snapshot = await agentNeedsReviewState();
        if (cancelled) return;
        applySummary(snapshot);
      } catch {
         
      }
    })();
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [applySummary]);

  const approve = useCallback(
    async (id: string) => {
      if (typeof id !== "string" || id.length === 0) return;
      userTouchedRef.current = true;
      const result = await agentApproveNeedsReview(id);
      applySummary(result.summary);
    },
    [applySummary],
  );

  const reject = useCallback(
    async (id: string) => {
      if (typeof id !== "string" || id.length === 0) return;
      userTouchedRef.current = true;
      const result = await agentRejectNeedsReview(id);
      applySummary(result.summary);
    },
    [applySummary],
  );

  return {
    pending: summary.pending,
    pendingCount: summary.pendingCount,
    approvedCount: summary.approvedCount,
    rejectedCount: summary.rejectedCount,
    approve,
    reject,
  };
}
