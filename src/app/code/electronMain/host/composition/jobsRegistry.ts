/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";
import type { HostJobRecord } from "../../../../../../packages/agents/main/src/core/stateShape";

export interface CreateJobsRegistryDeps {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
}

export function createJobsRegistry(deps: CreateJobsRegistryDeps) {
  const { state, emitPluginEvent } = deps;

  return {
    register: (job: Omit<HostJobRecord, "finishedAt">) => {
      state.jobsRegistry.set(job.id, { ...job });
      if (job.sessionId) emitPluginEvent("session/jobs", { sessionId: job.sessionId });
      return () => {
        state.jobsRegistry.delete(job.id);
        if (job.sessionId) emitPluginEvent("session/jobs", { sessionId: job.sessionId });
      };
    },
    update: (id: string, patch: Partial<HostJobRecord>) => {
      const current = state.jobsRegistry.get(id);
      if (!current) return;
      Object.assign(current, patch);
      if (current.sessionId) emitPluginEvent("session/jobs", { sessionId: current.sessionId });
    },
    list: (sessionId?: string) => [...state.jobsRegistry.values()]
      .filter((job) => sessionId === undefined || job.sessionId === sessionId)
      .map(({ controller, stop, output, error, ...job }) => job),
    get: (id: string) => state.jobsRegistry.get(id),
  };
}
