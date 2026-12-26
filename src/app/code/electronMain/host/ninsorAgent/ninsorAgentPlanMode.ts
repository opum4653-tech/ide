/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  BeforeAgentStartEvent,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionFactory,
} from "@earendil-works/pi-coding-agent";

export type NinsorAgentPlanState = {
  enabled: boolean;
  state: string;
  planText: string;
};

export type NinsorAgentPlanController = {
  getPlan: (sessionId: string) => Promise<NinsorAgentPlanState>;
  setEnabled: (sessionId: string, enabled: boolean) => Promise<NinsorAgentPlanState>;
  requestEnabled?: (sessionId: string, enabled: boolean) => Promise<NinsorAgentPlanState>;
  commitPending?: (sessionId: string) => Promise<NinsorAgentPlanState>;
  setPlan: (sessionId: string, planText: string) => Promise<NinsorAgentPlanState>;
  approve: (sessionId: string) => Promise<NinsorAgentPlanState>;
  reject: (sessionId: string) => Promise<NinsorAgentPlanState>;
};

export type NinsorAgentPlanModeOptions = {
  resolveController: () => NinsorAgentPlanController | undefined;
  policy?: string;
};

const DEFAULT_POLICY = [
  "## Plan mode",
  "You are working in plan mode. First reason about the requested work and produce a complete Markdown plan.",
  "Prefer inspection and read-only actions while the plan is being prepared; do not claim the plan is approved until the user approves it.",
  "When the plan is complete, call `planSet` with the full Markdown plan so the user can review and approve it.",
].join("\n");

function planId(context: { sessionManager: { getSessionId: () => string } }): string {
  return context.sessionManager.getSessionId();
}

function notify(context: { ui: { notify: (message: string, type?: "info" | "warning" | "error") => void } }, message: string, type: "info" | "warning" | "error" = "info"): void {
  context.ui.notify(message, type);
}

function summarize(state: NinsorAgentPlanState): string {
  const mode = state.enabled ? "enabled" : "disabled";
  const text = state.planText.trim();
  return `Plan mode ${mode} (${state.state}).${text ? `\n\n${text}` : ""}`;
}

async function handlePlanCommand(args: string, context: ExtensionCommandContext, options: NinsorAgentPlanModeOptions): Promise<void> {
  const controller = options.resolveController();
  if (!controller) {
    notify(context, "App plan service is unavailable.", "error");
    return;
  }
  const sessionId = planId(context);
  const input = args.trim();
  const [verb, ...rest] = input.split(/\s+/u);
  const value = rest.join(" ").trim();
  if (!verb || verb === "show" || verb === "status") {
    notify(context, summarize(await controller.getPlan(sessionId)));
    return;
  }
  if (verb === "on" || verb === "enable" || verb === "enabled") {
    notify(context, summarize(await (controller.requestEnabled?.(sessionId, true) ?? controller.setEnabled(sessionId, true))));
    return;
  }
  if (verb === "off" || verb === "disable" || verb === "disabled") {
    notify(context, summarize(await (controller.requestEnabled?.(sessionId, false) ?? controller.setEnabled(sessionId, false))));
    return;
  }
  if (verb === "set") {
    if (!value) throw new Error("/plan set requires plan text");
    notify(context, summarize(await controller.setPlan(sessionId, value)));
    return;
  }
  if (verb === "approve" || verb === "accept") {
    notify(context, summarize(await controller.approve(sessionId)));
    return;
  }
  if (verb === "reject" || verb === "deny") {
    notify(context, summarize(await controller.reject(sessionId)));
    return;
  }
  throw new Error(`Unknown /plan command: ${verb}. Use show, on, off, set, approve, or reject.`);
}

export function createNinsorPlanModeExtension(options: NinsorAgentPlanModeOptions): ExtensionFactory {
  return (ninsorAgent: ExtensionAPI) => {
    ninsorAgent.on("before_agent_start", async (event: BeforeAgentStartEvent, context) => {
      const controller = options.resolveController();
      if (!controller) return;
      if (controller.commitPending) await controller.commitPending(planId(context));
      const state = await controller.getPlan(planId(context));
      if (!state.enabled) return;
      const policy = options.policy?.trim() || DEFAULT_POLICY;
      return { systemPrompt: `${event.systemPrompt}\n\n${policy}` };
    });
    ninsorAgent.registerCommand("plan", {
      description: "Inspect or change Pi plan mode.",
      handler: (args, context) => handlePlanCommand(args, context, options),
    });
  };
}
