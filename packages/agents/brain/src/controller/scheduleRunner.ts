/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/schedules/`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type { SignalLane } from "../signals/signalLane";

export interface ScheduledTrigger {
  id: string;
  threadId: string;
  label: string;
  intervalMs: number;
  oneShot: boolean;
  prompt: string;
  active: boolean;
}

export class BrainScheduleRunner {
  private readonly jobs = new Map<string, { spec: ScheduledTrigger; timer: ReturnType<typeof setTimeout> }>();

  constructor(
    private readonly signalLane: SignalLane,
    private readonly onTrigger?: (job: ScheduledTrigger) => Promise<void> | void,
  ) {}

  schedule(input: {
    id?: string;
    threadId: string;
    label: string;
    intervalMs: number;
    oneShot?: boolean;
    prompt: string;
  }): ScheduledTrigger {
    const id = input.id ?? randomUUID();
    this.cancel(id);

    const spec: ScheduledTrigger = {
      id,
      threadId: input.threadId,
      label: input.label,
      intervalMs: Math.max(50, Math.floor(input.intervalMs)),
      oneShot: Boolean(input.oneShot),
      prompt: input.prompt,
      active: true,
    };

    const arm = () => {
      const timer = setTimeout(() => {
        void this.fire(spec).then(() => {
          if (!spec.oneShot && spec.active && this.jobs.has(id)) {
            arm();
          } else {
            spec.active = false;
            this.jobs.delete(id);
          }
        });
      }, spec.intervalMs);
      timer.unref?.();
      this.jobs.set(id, { spec, timer });
    };

    arm();
    return spec;
  }

  private async fire(spec: ScheduledTrigger): Promise<void> {
    if (!spec.active) return;
    await this.signalLane.sendSignal({
      threadId: spec.threadId,
      category: "reactive",
      transient: true,
      tagName: "scheduledReminder",
      contents: `[Schedule: ${spec.label}] ${spec.prompt}`,
      metadata: { scheduleId: spec.id },
    });
    await this.onTrigger?.(spec);
  }

  cancel(id: string): boolean {
    const existing = this.jobs.get(id);
    if (!existing) return false;
    existing.spec.active = false;
    clearTimeout(existing.timer);
    this.jobs.delete(id);
    return true;
  }

  list(): ScheduledTrigger[] {
    return [...this.jobs.values()].map((j) => ({ ...j.spec }));
  }

  dispose(): void {
    for (const entry of this.jobs.values()) {
      entry.spec.active = false;
      clearTimeout(entry.timer);
    }
    this.jobs.clear();
  }
}
