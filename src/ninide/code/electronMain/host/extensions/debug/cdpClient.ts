/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

interface PendingCall {
  resolve: (result: Record<string, unknown>) => void;
  reject: (err: Error) => void;
}

export interface CdpCallFrame {
  callFrameId: string;
  functionName: string;
  location: { scriptId: string; lineNumber: number; columnNumber?: number };
  url?: string;
}

export interface DebugTargetState {
  id: string;
  wsUrl: string;
  ws: WebSocket;
  nextMsgId: number;
  pending: Map<number, PendingCall>;
  pausedFrames: CdpCallFrame[];
  scripts: Map<string, string>;
  breakpoints: Array<{ breakpointId: string; location: string }>;
}

const debugTargets = new Map<string, DebugTargetState>();
let dbgSeq = 0;

export async function attachCdpTarget(wsOrPort: string | number): Promise<DebugTargetState> {
  let wsUrl = String(wsOrPort).trim();
  if (/^\d+$/.test(wsUrl)) {
    const res = await fetch(`http://127.0.0.1:${wsUrl}/json/list`);
    if (!res.ok) throw new Error(`Inspector endpoint HTTP ${res.status} on port ${wsUrl}`);
    const list = (await res.json()) as Array<{ webSocketDebuggerUrl?: string }>;
    const first = list.find((item) => Boolean(item.webSocketDebuggerUrl));
    if (!first?.webSocketDebuggerUrl) throw new Error(`No debuggable WebSocket target on port ${wsUrl}`);
    wsUrl = first.webSocketDebuggerUrl;
  }

  dbgSeq += 1;
  const id = `dbg-${dbgSeq}-${Date.now().toString(36)}`;
  const ws = new WebSocket(wsUrl);

  const state: DebugTargetState = {
    id,
    wsUrl,
    ws,
    nextMsgId: 1,
    pending: new Map(),
    pausedFrames: [],
    scripts: new Map(),
    breakpoints: [],
  };

  await new Promise<void>((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => rejectPromise(new Error(`Timed out connecting to ${wsUrl}`)), 8_000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      resolvePromise();
    }, { once: true });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      rejectPromise(new Error(`WebSocket connection failed for ${wsUrl}`));
    }, { once: true });
  });

  ws.addEventListener("message", (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as {
        id?: number;
        result?: Record<string, unknown>;
        error?: { message?: string };
        method?: string;
        params?: Record<string, unknown>;
      };
      if (typeof msg.id === "number") {
        const call = state.pending.get(msg.id);
        if (call) {
          state.pending.delete(msg.id);
          if (msg.error) call.reject(new Error(msg.error.message || "CDP error"));
          else call.resolve(msg.result ?? {});
        }
        return;
      }
      if (msg.method === "Debugger.scriptParsed" && msg.params) {
        const scriptId = String(msg.params.scriptId ?? "");
        const url = String(msg.params.url ?? "");
        if (scriptId && url) state.scripts.set(scriptId, url);
      } else if (msg.method === "Debugger.paused" && msg.params && Array.isArray(msg.params.callFrames)) {
        state.pausedFrames = msg.params.callFrames.map((f: Record<string, unknown>) => {
          const loc = (f.location ?? {}) as { scriptId?: string; lineNumber?: number; columnNumber?: number };
          const scriptId = String(loc.scriptId ?? "");
          return {
            callFrameId: String(f.callFrameId ?? ""),
            functionName: String(f.functionName ?? "<anonymous>") || "<anonymous>",
            location: { scriptId, lineNumber: Number(loc.lineNumber ?? 0), columnNumber: Number(loc.columnNumber ?? 0) },
            url: state.scripts.get(scriptId),
          };
        });
      } else if (msg.method === "Debugger.resumed") {
        state.pausedFrames = [];
      }
    } catch {
      // Ignore malformed CDP frames
    }
  });

  ws.addEventListener("close", () => {
    for (const p of state.pending.values()) p.reject(new Error("CDP connection closed"));
    state.pending.clear();
    debugTargets.delete(id);
  });

  debugTargets.set(id, state);
  await sendCdpCommand(id, "Debugger.enable", {});
  await sendCdpCommand(id, "Runtime.enable", {});
  return state;
}

export async function sendCdpCommand(
  targetId: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const state = debugTargets.get(targetId);
  if (!state) throw new Error(`Debug target not found: ${targetId}`);
  const id = state.nextMsgId;
  state.nextMsgId += 1;
  return new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => {
      state.pending.delete(id);
      rejectPromise(new Error(`CDP timeout waiting for ${method}`));
    }, 10_000);
    state.pending.set(id, {
      resolve: (res) => {
        clearTimeout(timer);
        resolvePromise(res);
      },
      reject: (err) => {
        clearTimeout(timer);
        rejectPromise(err);
      },
    });
    state.ws.send(JSON.stringify({ id, method, params }));
  });
}

export function getDebugTarget(targetId: string): DebugTargetState | undefined {
  return debugTargets.get(targetId);
}

export function disposeAllDebugTargets(): void {
  for (const t of debugTargets.values()) {
    try {
      t.ws.close();
    } catch {
      // Ignore
    }
  }
  debugTargets.clear();
}
