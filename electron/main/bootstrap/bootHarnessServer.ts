/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { writeFileSync } from "node:fs";
import { startHarnessServer, setActiveHarnessServer, type HarnessServer } from "../harness/harnessServer";
import { resolveHarnessAuthToken } from "../harness/harnessToken";
import { defaultHarnessRpcCachePath } from "../harness/harnessRpcStore";
import { perfTraceMark } from "../observability/perfTrace";

export interface BootHarnessServerDeps {
  agent: unknown;
  dispatchRpc: (req: unknown) => Promise<unknown> | unknown;
}

export async function bootHarnessServer(deps: BootHarnessServerDeps): Promise<HarnessServer | null> {
  perfTraceMark("harness-server-spawn");
  try {
    const started = await startHarnessServer({
      port: process.env.NINIDE_HARNESS_PORT ? Number(process.env.NINIDE_HARNESS_PORT) : 0,
      authToken: await resolveHarnessAuthToken({ envToken: process.env.NINIDE_HARNESS_TOKEN }),
      resumeTokenSecret: process.env.NINIDE_HARNESS_RESUME_SECRET ?? process.env.NINIDE_HARNESS_TOKEN,
      rpcCachePath: process.env.NINIDE_HARNESS_RPC_CACHE ?? defaultHarnessRpcCachePath(),
      agent: deps.agent as never,
      dispatchRpc: deps.dispatchRpc as never,
      lifecycleJournal: async (sessionId, event) => {
        const context = (deps.agent as { getContext?: () => { get: (key: string) => unknown } | undefined }).getContext?.();
        const appendLifecycleEntry = context?.get("agentHost") as { appendLifecycleEntry?: (id: string, event: unknown) => Promise<string> } | undefined;
        await appendLifecycleEntry?.appendLifecycleEntry?.(sessionId, event);
      },
    });
    setActiveHarnessServer(started.server);
    console.info(`[ninide-harness] listening at ${started.address.baseUrl}`);

    const harnessFile = process.env.NINIDE_HARNESS_FILE;
    if (harnessFile) {
      try {
        writeFileSync(harnessFile, JSON.stringify({
          baseUrl: started.address.baseUrl,
          token: started.address.token ?? process.env.NINIDE_HARNESS_TOKEN ?? "",
          host: started.address.host,
          port: started.address.port,
        }));
        console.info(`[ninide-harness] wrote ${harnessFile}`);
      } catch (error) {
        console.error(`[ninide-harness] failed to write ${harnessFile}:`, error);
      }
    }
    return started.server;
  } catch (error) {
    console.error("[ninide-harness] server failed to start:", error);
    return null;
  }
}
