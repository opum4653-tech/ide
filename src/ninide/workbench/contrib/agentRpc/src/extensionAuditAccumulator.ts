/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  parseExtensionAuditReport,
  summarizeExtensionAuditReports,
  type ExtensionAuditReport,
  type ExtensionAuditSummary,
} from "./extensionAuditEventParser";

export interface ExtensionAuditPluginEvent {
  type: string;
  payload: unknown;
  timestamp?: string;
}

export type ExtensionAuditListener = (
  report: ExtensionAuditReport,
  receivedAt: string,
) => void;
export type ExtensionAuditUnlisten = () => void;

export interface ExtensionAuditAccumulator {
   
  handle(event: ExtensionAuditPluginEvent): boolean;
   
  snapshot(): ExtensionAuditReport[];
   
  summary(): ExtensionAuditSummary;
   
  clear(): void;
   
  subscribe(listener: ExtensionAuditListener): ExtensionAuditUnlisten;
}

export function createExtensionAuditAccumulator(): ExtensionAuditAccumulator {
  const log: ExtensionAuditReport[] = [];
  const listeners = new Set<ExtensionAuditListener>();
  return {
    handle(event) {
      if (!event || typeof event !== "object") return false;
      if (event.type !== "pi/extension-policy-report") return false;
      const parsed = parseExtensionAuditReport(event.payload);
      if (!parsed) return false;
      log.push(parsed);
      const receivedAt =
        typeof event.timestamp === "string" ? event.timestamp : new Date().toISOString();
      for (const listener of listeners) {
        try {
          listener(parsed, receivedAt);
        } catch {
           
        }
      }
      return true;
    },
    snapshot() {
      return [...log];
    },
    summary() {
      return summarizeExtensionAuditReports(log);
    },
    clear() {
      log.length = 0;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
