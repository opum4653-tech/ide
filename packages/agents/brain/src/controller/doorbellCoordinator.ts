/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted in part from OpenCode (`SessionRunCoordinator` doorbell wake/drain pattern):
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

export type CoordinatorTaskKind = "prompt" | "followUp" | "schedule" | "plan" | "wake";
export type CoordinatorPriority = "high" | "normal";
export type CoordinatorLaneState = "idle" | "running" | "draining";

interface QueuedTask<T = unknown> {
  kind: CoordinatorTaskKind;
  priority: CoordinatorPriority;
  signal?: AbortSignal;
  fn: (runSignal: AbortSignal) => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
  cleanupSignalListener?: () => void;
}

interface PendingWake {
  fn: (runSignal: AbortSignal) => Promise<void>;
  resolvers: Array<{ resolve: () => void; reject: (err: unknown) => void }>;
}

interface SessionLane {
  state: CoordinatorLaneState;
  activeController: AbortController | null;
  activeKind: CoordinatorTaskKind | null;
  queue: QueuedTask[];
  pendingWake: PendingWake | null;
  idleWaiters: Set<() => void>;
  drainingPromise: Promise<void> | null;
}

export interface SessionLaneSnapshot {
  sessionId: string;
  state: CoordinatorLaneState;
  activeKind: CoordinatorTaskKind | null;
  queuedCount: number;
  hasPendingWake: boolean;
}

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) return reason;
  const msg = typeof reason === "string" && reason.trim() ? reason.trim() : "Session run aborted";
  return Object.assign(new Error(msg), { name: "AbortError" });
}

export class SessionRunCoordinator {
  private readonly lanes = new Map<string, SessionLane>();

  private ensureLane(sessionId: string): SessionLane {
    let lane = this.lanes.get(sessionId);
    if (!lane) {
      lane = {
        state: "idle",
        activeController: null,
        activeKind: null,
        queue: [],
        pendingWake: null,
        idleWaiters: new Set(),
        drainingPromise: null,
      };
      this.lanes.set(sessionId, lane);
    }
    return lane;
  }

  private settleIfIdle(sessionId: string, lane: SessionLane): void {
    if (lane.activeController !== null || lane.queue.length > 0 || lane.pendingWake !== null) {
      return;
    }
    lane.state = "idle";
    lane.activeKind = null;
    for (const notify of lane.idleWaiters) {
      notify();
    }
    lane.idleWaiters.clear();
    if (lane.idleWaiters.size === 0) {
      this.lanes.delete(sessionId);
    }
  }

  private enqueueSorted(lane: SessionLane, item: QueuedTask): void {
    if (item.priority === "high") {
      const firstNormal = lane.queue.findIndex((q) => q.priority !== "high");
      if (firstNormal >= 0) {
        lane.queue.splice(firstNormal, 0, item);
        return;
      }
    }
    lane.queue.push(item);
  }

  private kickDrain(sessionId: string, lane: SessionLane): void {
    if (lane.drainingPromise) return;
    const loop = (async () => {
      try {
        await this.drainLane(sessionId, lane);
      } finally {
        lane.drainingPromise = null;
        if (lane.queue.length > 0 || lane.pendingWake !== null) {
          this.kickDrain(sessionId, lane);
        } else {
          this.settleIfIdle(sessionId, lane);
        }
      }
    })();
    lane.drainingPromise = loop;
  }

  private async drainLane(sessionId: string, lane: SessionLane): Promise<void> {
    while (lane.queue.length > 0 || lane.pendingWake !== null) {
      const next = lane.queue.shift();
      if (next) {
        next.cleanupSignalListener?.();
        if (next.signal?.aborted) {
          next.reject(createAbortError(next.signal.reason));
          continue;
        }
        await this.executeTask(lane, next.kind, next.signal, next.fn).then(next.resolve, next.reject);
        continue;
      }

      const wake = lane.pendingWake;
      if (wake) {
        lane.pendingWake = null;
        try {
          await this.executeTask(lane, "wake", undefined, wake.fn);
          for (const w of wake.resolvers) w.resolve();
        } catch (err) {
          for (const w of wake.resolvers) w.reject(err);
        }
      }
    }
  }

  private async executeTask<T>(
    lane: SessionLane,
    kind: CoordinatorTaskKind,
    externalSignal: AbortSignal | undefined,
    fn: (runSignal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    lane.state = "running";
    lane.activeKind = kind;
    lane.activeController = controller;

    const onExternalAbort = (): void => {
      controller.abort(createAbortError(externalSignal?.reason));
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort(createAbortError(externalSignal.reason));
      } else {
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    try {
      if (controller.signal.aborted) {
        throw createAbortError(controller.signal.reason);
      }
      return await fn(controller.signal);
    } finally {
      externalSignal?.removeEventListener("abort", onExternalAbort);
      if (lane.activeController === controller) {
        lane.activeController = null;
        lane.activeKind = null;
        lane.state = lane.queue.length > 0 || lane.pendingWake !== null ? "draining" : "idle";
      }
    }
  }

  schedule<T>(
    sessionId: string,
    kind: CoordinatorTaskKind,
    fn: (runSignal: AbortSignal) => Promise<T>,
    options?: { signal?: AbortSignal; priority?: CoordinatorPriority },
  ): Promise<T> {
    if (options?.signal?.aborted) {
      return Promise.reject(createAbortError(options.signal.reason));
    }
    const lane = this.ensureLane(sessionId);
    const priority = options?.priority ?? (kind === "prompt" ? "high" : "normal");

    return new Promise<T>((resolve, reject) => {
      const item: QueuedTask<T> = {
        kind,
        priority,
        signal: options?.signal,
        fn,
        resolve,
        reject,
      };
      if (options?.signal) {
        const onAbort = (): void => {
          const idx = lane.queue.indexOf(item as QueuedTask);
          if (idx >= 0) {
            lane.queue.splice(idx, 1);
            reject(createAbortError(options.signal?.reason));
            this.settleIfIdle(sessionId, lane);
          }
        };
        options.signal.addEventListener("abort", onAbort, { once: true });
        item.cleanupSignalListener = () => options.signal?.removeEventListener("abort", onAbort);
      }

      this.enqueueSorted(lane, item as QueuedTask);
      this.kickDrain(sessionId, lane);
    });
  }

  wake(sessionId: string, fn: (runSignal: AbortSignal) => Promise<void>): Promise<void> {
    const lane = this.ensureLane(sessionId);
    return new Promise<void>((resolve, reject) => {
      if (lane.pendingWake) {
        // Coalesce rapid background wake bursts onto a single pending wake run
        lane.pendingWake.fn = fn;
        lane.pendingWake.resolvers.push({ resolve, reject });
      } else {
        lane.pendingWake = {
          fn,
          resolvers: [{ resolve, reject }],
        };
      }
      this.kickDrain(sessionId, lane);
    });
  }

  interrupt(sessionId: string, reason = "Session run interrupted"): { abortedActive: boolean; droppedQueued: number } {
    const lane = this.lanes.get(sessionId);
    if (!lane) return { abortedActive: false, droppedQueued: 0 };

    const abortErr = createAbortError(reason);
    let dropped = 0;

    while (lane.queue.length > 0) {
      const queued = lane.queue.shift()!;
      queued.cleanupSignalListener?.();
      queued.reject(abortErr);
      dropped += 1;
    }

    if (lane.pendingWake) {
      const wake = lane.pendingWake;
      lane.pendingWake = null;
      for (const w of wake.resolvers) w.reject(abortErr);
      dropped += 1;
    }

    const hadActive = lane.activeController !== null;
    lane.activeController?.abort(abortErr);
    this.settleIfIdle(sessionId, lane);
    return { abortedActive: hadActive, droppedQueued: dropped };
  }

  isRunning(sessionId: string): boolean {
    const lane = this.lanes.get(sessionId);
    return Boolean(lane && (lane.state !== "idle" || lane.activeController !== null));
  }

  getSnapshot(sessionId: string): SessionLaneSnapshot {
    const lane = this.lanes.get(sessionId);
    return {
      sessionId,
      state: lane?.state ?? "idle",
      activeKind: lane?.activeKind ?? null,
      queuedCount: lane?.queue.length ?? 0,
      hasPendingWake: Boolean(lane?.pendingWake),
    };
  }

  hasQueuedWork(sessionId: string): boolean {
    const lane = this.lanes.get(sessionId);
    return Boolean(lane && (lane.queue.length > 0 || lane.pendingWake !== null));
  }

  async awaitIdle(sessionId: string): Promise<void> {
    const lane = this.lanes.get(sessionId);
    if (!lane || (lane.state === "idle" && lane.activeController === null && lane.queue.length === 0 && !lane.pendingWake)) {
      return;
    }
    await new Promise<void>((resolve) => {
      lane.idleWaiters.add(resolve);
    });
  }
}

let sharedCoordinator = new SessionRunCoordinator();

export function getSessionRunCoordinator(): SessionRunCoordinator {
  return sharedCoordinator;
}

export function resetSessionRunCoordinatorForTests(): void {
  sharedCoordinator = new SessionRunCoordinator();
}
