/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardedTool } from "../common/toolSafety";
import { attachCdpTarget, getDebugTarget, sendCdpCommand } from "../../../common/tools/debug/cdpClient";

export function registerCdpDebugTools(ninsorAgent: ExtensionAPI): void {
  registerGuardedTool(ninsorAgent, {
    name: "dbgAttach",
    label: "Attach CDP debugger",
    description: "Attach to a Node.js --inspect port or Chrome DevTools WebSocket debugger URL.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: "Inspector port number (e.g. '9229') or ws:// debugger URL" },
      },
      required: ["target"],
    },
    execute: async (_id, params) => {
      const state = await attachCdpTarget(String(params.target));
      return {
        content: [{ type: "text", text: `Attached debugger ${state.id} (${state.wsUrl})` }],
        details: { ok: true, id: state.id, wsUrl: state.wsUrl },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "dbgBreak",
    label: "Set or remove breakpoint",
    description: "Set or remove a CDP breakpoint by file URL/path pattern and 1-based line number.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Debugger session ID from dbgAttach" },
        action: { type: "string", enum: ["set", "remove"], description: "Set or remove breakpoint" },
        urlRegex: { type: "string", description: "File path/URL regex for 'set'" },
        line: { type: "number", description: "1-based line number for 'set'" },
        condition: { type: "string", description: "Optional conditional JS expression" },
        breakpointId: { type: "string", description: "Breakpoint ID to remove when action='remove'" },
      },
      required: ["id", "action"],
    },
    execute: async (_id, params) => {
      const targetId = String(params.id);
      const target = getDebugTarget(targetId);
      if (!target) throw new Error(`Debug session not found: ${targetId}`);

      if (params.action === "remove") {
        const bpId = String(params.breakpointId ?? "");
        if (!bpId) throw new Error("breakpointId is required when action='remove'");
        await sendCdpCommand(targetId, "Debugger.removeBreakpoint", { breakpointId: bpId });
        target.breakpoints = target.breakpoints.filter((b) => b.breakpointId !== bpId);
        return { content: [{ type: "text", text: `Removed breakpoint ${bpId}` }], details: { ok: true, breakpointId: bpId } };
      }

      const urlRegex = String(params.urlRegex ?? "").trim();
      const lineNumber = Math.max(0, Number(params.line ?? 1) - 1);
      if (!urlRegex) throw new Error("urlRegex is required when action='set'");
      const res = await sendCdpCommand(targetId, "Debugger.setBreakpointByUrl", {
        urlRegex,
        lineNumber,
        ...(params.condition ? { condition: String(params.condition) } : {}),
      });
      const bpId = String(res.breakpointId ?? "");
      target.breakpoints.push({ breakpointId: bpId, location: `${urlRegex}:${lineNumber + 1}` });
      return {
        content: [{ type: "text", text: `Breakpoint ${bpId} set at ${urlRegex}:${lineNumber + 1}` }],
        details: { ok: true, breakpointId: bpId, locations: res.locations },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "dbgStep",
    label: "Control debugger stepping",
    description: "Control execution of an attached CDP debug target: pause, resume, stepOver, stepInto, stepOut.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Debugger session ID" },
        action: { type: "string", enum: ["pause", "resume", "stepOver", "stepInto", "stepOut"], description: "Step action" },
      },
      required: ["id", "action"],
    },
    execute: async (_id, params) => {
      const targetId = String(params.id);
      const map: Record<string, string> = {
        pause: "Debugger.pause",
        resume: "Debugger.resume",
        stepOver: "Debugger.stepOver",
        stepInto: "Debugger.stepInto",
        stepOut: "Debugger.stepOut",
      };
      const method = map[String(params.action)];
      if (!method) throw new Error(`Unknown step action: ${String(params.action)}`);
      await sendCdpCommand(targetId, method, {});
      await new Promise((r) => setTimeout(r, 100));
      const frames = getDebugTarget(targetId)?.pausedFrames ?? [];
      return {
        content: [{ type: "text", text: `${method} executed (pausedFrames=${frames.length})` }],
        details: { ok: true, method, pausedFrameCount: frames.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "dbgStack",
    label: "Inspect paused callstack",
    description: "Inspect the current paused call stack frames and source URLs from an attached debug session.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Debugger session ID" },
      },
      required: ["id"],
    },
    execute: async (_id, params) => {
      const target = getDebugTarget(String(params.id));
      if (!target) throw new Error(`Debug session not found: ${String(params.id)}`);
      const frames = target.pausedFrames.map((f, idx) => ({
        index: idx,
        callFrameId: f.callFrameId,
        functionName: f.functionName,
        url: f.url ?? f.location.scriptId,
        line: f.location.lineNumber + 1,
        column: (f.location.columnNumber ?? 0) + 1,
      }));
      return {
        content: [{ type: "text", text: frames.length ? JSON.stringify(frames, null, 2) : "Target is not currently paused." }],
        details: { ok: true, paused: frames.length > 0, frames },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
          name: "dbgEval",
      label: "Evaluate expression in debugger",
      description: "Evaluate a JS expression in the paused call frame or target global runtime.",
      access: "exec",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Debugger session ID" },
        expression: { type: "string", description: "JavaScript expression to evaluate" },
        callFrameId: { type: "string", description: "Optional paused callFrameId from dbgStack" },
      },
      required: ["id", "expression"],
    },
    execute: async (_id, params) => {
      const targetId = String(params.id);
      const target = getDebugTarget(targetId);
      if (!target) throw new Error(`Debug session not found: ${targetId}`);
      const expr = String(params.expression);
      const frameId = typeof params.callFrameId === "string" ? params.callFrameId : target.pausedFrames[0]?.callFrameId;
      const res = frameId
        ? await sendCdpCommand(targetId, "Debugger.evaluateOnCallFrame", { callFrameId: frameId, expression: expr, returnByValue: true })
        : await sendCdpCommand(targetId, "Runtime.evaluate", { expression: expr, returnByValue: true });
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
        details: { ok: true, result: res.result, exceptionDetails: res.exceptionDetails },
      };
    },
  });
}
