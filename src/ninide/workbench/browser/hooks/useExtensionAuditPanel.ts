/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import {
  agentOnPluginEvent,
  agentPluginEvents,
} from "@ninide/ui-contract/pi-client";
import {
  createExtensionAuditAccumulator,
  type ExtensionAuditAccumulator,
  type ExtensionAuditPluginEvent,
} from "@ninide/agent-rpc/extension-audit-accumulator";
import type {
  ExtensionAuditReport,
  ExtensionAuditSummary,
} from "@ninide/agent-rpc/extension-audit-event-parser";

export interface UseExtensionAuditPanelResult {
  reports: ExtensionAuditReport[];
  summary: ExtensionAuditSummary;
  clear: () => void;
}

export function useExtensionAuditPanel(): UseExtensionAuditPanelResult {
  const accumulatorRef = useRef<ExtensionAuditAccumulator | null>(null);
  if (accumulatorRef.current === null) {
    accumulatorRef.current = createExtensionAuditAccumulator();
  }
  const accumulator = accumulatorRef.current;
  const [reports, setReports] = useState<ExtensionAuditReport[]>(() => accumulator.snapshot());
  const [summary, setSummary] = useState<ExtensionAuditSummary>(() => accumulator.summary());

  const refresh = useCallback(() => {
    setReports(accumulator.snapshot());
    setSummary(accumulator.summary());
  }, [accumulator]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      try {
        const dispose = await agentOnPluginEvent((event: ExtensionAuditPluginEvent) => {
          accumulator.handle(event);
          refresh();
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
          accumulator.handle(event as ExtensionAuditPluginEvent);
        }
        refresh();
      } catch {

      }
    })();
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [accumulator, refresh]);

  const clear = useCallback(() => {
    accumulator.clear();
    refresh();
  }, [accumulator, refresh]);

  return { reports, summary, clear };
}
