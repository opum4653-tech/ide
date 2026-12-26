/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { agentPermissionBridge } from "../../../../../../code/electronMain/host/bridges/agentPermissionBridge";
import { setWorkingMemoryFocus } from "../../../../../../code/electronMain/host/context/sessionTracker";
import { requestInteractiveQuestions } from "../../../../../../code/electronMain/host/permissions/hookPermission";
import { resolveActiveCwd } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

export interface QuestionAnswerEntry {
  selected: string[];
  freeText: string | null;
  skipped: boolean;
}

export function normalizeQuestionResult(
  questions: ReadonlyArray<{ id: string; question: string }>,
  raw: {
    cancelled: boolean;
    answers: Record<string, string | string[]>;
    annotations?: Record<string, { preview?: string; notes?: string }>;
  },
): { answers: Record<string, QuestionAnswerEntry> } {
  const out: Record<string, QuestionAnswerEntry> = {};
  for (const q of questions) {
    const key = q.question || q.id;
    const ans = raw.answers[key] ?? raw.answers[q.id];
    const note = raw.annotations?.[key]?.notes ?? raw.annotations?.[q.id]?.notes ?? null;
    if (raw.cancelled || (ans === undefined && !note)) {
      out[q.id] = { selected: [], freeText: null, skipped: true };
      continue;
    }
    const arr = Array.isArray(ans) ? ans.map(String) : typeof ans === "string" && ans ? [ans] : [];
    const selected = arr.filter((v) => v !== "Other");
    out[q.id] = {
      selected,
      freeText: note,
      skipped: selected.length === 0 && !note,
    };
  }
  return { answers: out };
}

export function registerWorkflowFlowTools(ninsorAgent: ExtensionAPI, baseCwd = ""): void {
  registerGuardedTool(ninsorAgent, {
    name: "askQuestions",
    label: "Ask user questions",
    description:
      "Ask the user one or more structured clarification questions with optional choices and free-text notes (Copilot vscode_askQuestions equivalent).",
    access: "readonly",
    timeoutMs: 0,
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short card title" },
        questions: {
          type: "array",
          description: "Questions to present to the user",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              question: { type: "string" },
              header: { type: "string" },
              multiSelect: { type: "boolean" },
              options: {
                type: "array",
                items: {
                  oneOf: [
                    { type: "string" },
                    {
                      type: "object",
                      properties: { label: { type: "string" }, description: { type: "string" } },
                      required: ["label"],
                    },
                  ],
                },
              },
            },
            required: ["id", "question"],
          },
        },
      },
      required: ["questions"],
    },
    execute: async (toolCallId, params, _signal, _onUpdate, ctx) => {
      const rawQuestions = Array.isArray(params.questions) ? params.questions : [];
      if (rawQuestions.length === 0) {
        throw new Error("'questions' must be a non-empty array.");
      }
      const normalizedQuestions = rawQuestions.map((item, idx) => {
        const q = (item ?? {}) as Record<string, unknown>;
        return {
          id: typeof q.id === "string" && q.id.trim() ? q.id.trim() : `q${idx + 1}`,
          question: String(q.question ?? "").trim(),
          ...(typeof q.header === "string" ? { header: q.header } : {}),
          ...(typeof q.multiSelect === "boolean" ? { multiSelect: q.multiSelect } : {}),
          ...(Array.isArray(q.options) ? { options: q.options as Array<{ label: string; description?: string } | string> } : {}),
        };
      });
      const sessionId = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)
        ?.sessionManager?.getSessionId?.();
      const raw = await requestInteractiveQuestions({
        sessionId,
        toolCallId,
        title: typeof params.title === "string" ? params.title : undefined,
        questions: normalizedQuestions,
      });
      const result = normalizeQuestionResult(normalizedQuestions, raw);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: { ok: true, cancelled: raw.cancelled, ...result },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "switchAgent",
    label: "Switch agent mode",
    description:
      "Switch the active execution mode between 'agent', 'plan', 'debug', and 'ask' (Copilot switch_agent equivalent).",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["agent", "plan", "debug", "ask"],
          description: "Target execution mode",
        },
      },
      required: ["mode"],
    },
    execute: async (_id, params) => {
      const mode = String(params.mode ?? "").toLowerCase();
      if (mode !== "agent" && mode !== "plan" && mode !== "debug" && mode !== "ask") {
        throw new Error(`Unsupported mode '${mode}'. Expected one of: agent, plan, debug, ask.`);
      }
      agentPermissionBridge.writeMode(mode);
      return {
        content: [
          {
            type: "text",
            text: `Switched active mode to '${mode}'. Toolset and system directives will follow '${mode}' constraints on the next turn.`,
          },
        ],
        details: { ok: true, mode },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "setFocus",
    label: "Update live phase focus",
    description:
      "Update the real-time UI status summary shown to the user on multi-step tasks (concise 3-8 word present-participle phrase, e.g. 'Inspecting auth token refresh flow').",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        focus: {
          type: "string",
          description: "Concise present-participle phrase describing the current high-level goal",
        },
      },
      required: ["focus"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const cwd = resolveActiveCwd(baseCwd || process.cwd(), ctx);
      const cleaned = setWorkingMemoryFocus(cwd, typeof params.focus === "string" ? params.focus : "");
      if (!cleaned) {
        throw new Error("'focus' must be a non-empty concise phrase.");
      }
      return {
        content: [{ type: "text", text: `Focus updated: ${cleaned}` }],
        details: { ok: true, focus: cleaned },
      };
    },
  });
}
