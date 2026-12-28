/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { syncSessionTasksFromTool } from "./taskService";

export function handleToolExecutionSuccessSideEffects(args: {
  sessionId: string;
  toolCallId: string;
  endedToolName: string;
  details: Record<string, unknown> | undefined;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  emitPluginEvent: (channel: string, payload: unknown) => void;
}): void {
  const { sessionId, toolCallId, endedToolName, details, emitRendererEvent, emitPluginEvent } = args;

  if (endedToolName === "taskManage") {
    const taskList = Array.isArray(details?.tasks)
      ? (details.tasks as Array<{ id?: unknown; title?: unknown; content?: unknown; status?: unknown; blockedBy?: unknown }>)
      : null;
    if (taskList) {
      void syncSessionTasksFromTool(sessionId, taskList)
        .catch(() => undefined)
        .finally(() => {
          emitRendererEvent("pi://task-update", { sessionId, source: endedToolName });
        });
    } else {
      emitRendererEvent("pi://task-update", { sessionId, source: endedToolName });
    }
  } else if (endedToolName === "artWrite" || endedToolName === "write" || endedToolName === "edit" || endedToolName === "multiEdit" || endedToolName === "apply_patch") {
    emitPluginEvent("session/artifacts-changed", { sessionId, toolCallId });
  } else if (endedToolName === "planSet") {
    emitRendererEvent("pi://task-update", { sessionId, source: "planSet" });
    const md = typeof details?.markdown === "string" ? details.markdown : "";
    if (md) {
      const entries = md
        .split(/\r?\n/)
        .map((line) => /^\s*(?:[-*]\s+\[([ xX])\]\s+|(?:\d+\.|#{2,3})\s+)(.+)$/.exec(line))
        .filter((m): m is RegExpExecArray => Boolean(m && m[2]?.trim()))
        .slice(0, 40)
        .map((m) => ({
          content: m[2].trim(),
          status: m[1] && m[1].toLowerCase() === "x" ? ("completed" as const) : ("pending" as const),
          priority: "medium" as const,
        }));
      if (entries.length > 0) {
        emitRendererEvent("pi://update", { sessionId, type: "plan", plan: { entries } });
        // Keep the Tasks panel on the same plan entries (one task source for UI).
        void syncSessionTasksFromTool(sessionId, entries).catch(() => undefined);
      }
      const headingMatch = /^\s*#\s+(.+)$/m.exec(md);
      const title = headingMatch?.[1]?.trim() || "Implementation Plan";
      const fileMatches = Array.from(
        new Set(
          Array.from(md.matchAll(/`([a-zA-Z0-9_./\\-]+\.[a-zA-Z0-9]{1,8})`/g))
            .map((m) => m[1])
            .filter((p) => p.includes("/") || p.includes("\\")),
        ),
      ).slice(0, 16);
      const planFilePath =
        typeof details?.planFile === "string"
          ? details.planFile
          : typeof details?.planPath === "string"
            ? details.planPath
            : typeof details?.filePath === "string"
              ? details.filePath
              : undefined;
      emitRendererEvent("pi://update", {
        sessionId,
        type: "plan_proposal",
        proposal: {
          planId: toolCallId || `plan-${Date.now()}`,
          sessionId,
          title,
          markdown: md,
          ...(planFilePath ? { planFilePath } : {}),
          affectedFiles: fileMatches,
          steps: entries.map((e) => ({ content: e.content, status: e.status })),
          status: "awaiting_approval",
          updatedAt: Date.now(),
        },
      });
    }
  } else if (endedToolName === "submitPlan") {
    emitRendererEvent("pi://task-update", { sessionId, source: "submitPlan" });
  }
  if (endedToolName === "artWrite" && details && typeof details.path === "string") {
    const artifactName = typeof details.name === "string" ? details.name : "artifact.md";
    emitRendererEvent("pi://update", {
      sessionId,
      type: "brain_artifact",
      artifact: {
        name: artifactName,
        path: details.path,
        sessionId,
      },
    });
  }
}
