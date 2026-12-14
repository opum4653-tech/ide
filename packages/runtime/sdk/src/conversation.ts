/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  High-level streaming conversation client adapted from OpenHands SDK (MIT License).
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import {
  mapHarnessFrameToSdkEvent,
  SseFrameBuffer,
  type SdkEvent,
  type SdkExecutionStatus,
} from "./events";
import {
  NEVER_CONFIRM_POLICY,
  shouldConfirmAction,
  type ConfirmationPolicy,
} from "./security";
import { ConversationStats, TrajectoryRecorder } from "./stats";

export type HarnessRpcCall = <T = unknown>(
  method: string,
  params?: Record<string, unknown>,
) => Promise<{ type: "server-response"; rpcId: string; result: T }>;

export interface ConversationTransport {
  baseUrl: string;
  token: string;
  request: HarnessRpcCall;
}

export interface AgentConversationOptions {
  sessionId?: string;
  cwd?: string;
  confirmationPolicy?: ConfirmationPolicy;
  trajectoryPath?: string;
  fetchImpl?: typeof fetch;
}

export type SdkEventListener = (event: SdkEvent) => void;

/**
 * Stateful, OpenHands-aligned programmatic conversation controller backed by Ninsor's HarnessServer.
 */
export class AgentConversation {
  readonly sessionId: string;
  readonly stats = new ConversationStats();
  readonly trajectory: TrajectoryRecorder;
  private statusValue: SdkExecutionStatus = "idle";
  private lastSequence = -1;
  private readonly listeners = new Set<SdkEventListener>();
  private streamAbort: AbortController | null = null;
  private readonly settledWaiters: Array<{
    resolve: (status: SdkExecutionStatus) => void;
    reject: (error: Error) => void;
  }> = [];

  constructor(
    private readonly transport: ConversationTransport,
    private readonly options: AgentConversationOptions = {},
  ) {
    this.sessionId = options.sessionId?.trim() || randomUUID();
    this.trajectory = new TrajectoryRecorder(options.trajectoryPath);
  }

  get status(): SdkExecutionStatus {
    return this.statusValue;
  }

  onEvent(listener: SdkEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async initSession(cwd = this.options.cwd): Promise<unknown> {
    return this.transport.request("agent:init", cwd ? { cwd } : {});
  }

  async send(text: string, opts: { cwd?: string; model?: string; autoMode?: boolean } = {}): Promise<unknown> {
    this.setStatus("running");
    if (opts.model) {
      await this.setModel(opts.model);
    }
    return this.transport.request("agent:prompt", {
      text,
      sessionId: this.sessionId,
      ...(opts.cwd ?? this.options.cwd ? { cwd: opts.cwd ?? this.options.cwd } : {}),
      ...(opts.autoMode !== undefined ? { autoMode: opts.autoMode } : {}),
    });
  }

  async followUp(text: string): Promise<unknown> {
    return this.transport.request("agent:follow-up", {
      text,
      sessionId: this.sessionId,
    });
  }

  async steer(text: string): Promise<unknown> {
    return this.transport.request("agent:steer", {
      text,
      sessionId: this.sessionId,
    });
  }

  async setModel(modelId: string): Promise<unknown> {
    return this.transport.request("agent:set-model", {
      modelId,
      sessionId: this.sessionId,
    });
  }

  async abort(): Promise<unknown> {
    return this.transport.request("agent:abort", {
      sessionId: this.sessionId,
    });
  }

  async confirmAction(
    approvalRpcId: string,
    decision: "allow" | "allow_always" | "deny",
  ): Promise<{ accepted: boolean; reason?: string }> {
    const fetchFn = this.options.fetchImpl ?? fetch;
    const res = await fetchFn(`${this.transport.baseUrl}/api/respond`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.transport.token}`,
      },
      body: JSON.stringify({
        type: "client-response",
        rpcId: approvalRpcId,
        result: {
          ok: true,
          value:
            decision === "deny"
              ? { optionId: "deny", cancelled: true }
              : { optionId: decision },
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`confirmAction HTTP ${res.status}`);
    }
    return (await res.json()) as { accepted: boolean; reason?: string };
  }

  /**
   * Opens a typed SSE stream against `/api/events.mux` (resuming from `lastSequence` if reconnected).
   */
  async subscribe(streamKind: "mux" | "host" = "mux"): Promise<void> {
    this.stopStream();
    const controller = new AbortController();
    this.streamAbort = controller;
    const fetchFn = this.options.fetchImpl ?? fetch;
    const sinceQuery = this.lastSequence >= 0 ? `?since=${encodeURIComponent(String(this.lastSequence))}` : "";
    const endpoint = streamKind === "host" ? "events.host" : "events.mux";
    const response = await fetchFn(`${this.transport.baseUrl}/api/${endpoint}${sinceQuery}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.transport.token}`,
      },
      signal: controller.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`Event stream HTTP ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parser = new SseFrameBuffer();
    try {
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        const frames = parser.push(decoder.decode(value, { stream: true }));
        for (const frame of frames) {
          const event = mapHarnessFrameToSdkEvent(frame);
          if (event) {
            this.handleIncomingEvent(event);
          }
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        throw error;
      }
    } finally {
      reader.releaseLock();
    }
  }

  stopStream(): void {
    if (this.streamAbort) {
      this.streamAbort.abort();
      this.streamAbort = null;
    }
  }

  close(): void {
    this.stopStream();
    this.listeners.clear();
  }

  waitForSettled(timeoutMs = 300_000): Promise<SdkExecutionStatus> {
    if (this.statusValue === "finished" || this.statusValue === "idle" || this.statusValue === "error") {
      return Promise.resolve(this.statusValue);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.settledWaiters.indexOf(entry);
        if (idx !== -1) this.settledWaiters.splice(idx, 1);
        reject(new Error(`Conversation did not settle within ${timeoutMs}ms`));
      }, timeoutMs);
      const entry = {
        resolve: (status: SdkExecutionStatus) => {
          clearTimeout(timer);
          resolve(status);
        },
        reject: (err: Error) => {
          clearTimeout(timer);
          reject(err);
        },
      };
      this.settledWaiters.push(entry);
    });
  }

  /**
   * Feeds a mapped SDK event directly (used both by live SSE streaming and deterministic tests).
   */
  handleIncomingEvent(event: SdkEvent): void {
    if (event.sessionId !== this.sessionId && event.sessionId !== "default") {
      return;
    }
    if (typeof event.sequence === "number" && event.sequence > this.lastSequence) {
      this.lastSequence = event.sequence;
    }
    this.trajectory.record(event);
    if (event.kind === "statusUpdate") {
      this.setStatus(event.status);
    } else if (event.kind === "error") {
      this.setStatus("error");
    } else if (event.kind === "securityAnalysis") {
      const policy = this.options.confirmationPolicy ?? NEVER_CONFIRM_POLICY;
      if (shouldConfirmAction(policy, event.risk)) {
        this.setStatus("waitingConfirmation");
      }
    }
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors so stream consumption continues reliably.
      }
    }
  }

  private setStatus(next: SdkExecutionStatus): void {
    this.statusValue = next;
    if (next === "finished" || next === "idle" || next === "error") {
      while (this.settledWaiters.length > 0) {
        const waiter = this.settledWaiters.shift()!;
        waiter.resolve(next);
      }
    }
  }
}
