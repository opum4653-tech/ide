/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, unlinkSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { agentHome } from "@app/storage";
import { startHarnessServer, setActiveHarnessServer, type HarnessServer } from "../localServer/agentServer";
import { resolveHarnessAuthToken } from "../localServer/serverToken";
import { defaultHarnessRpcCachePath } from "../localServer/serverRpcStore";
import { perfTraceMark } from "../diagnostics/perfTrace";

export interface BootHarnessServerDeps {
  agent: unknown;
  dispatchRpc: (req: unknown) => Promise<unknown> | unknown;
}

export function defaultHarnessDiscoveryPath(): string {
  return (
    process.env.APP_LOCAL_SERVER_FILE?.trim() ||
    process.env.APP_HARNESS_FILE?.trim() ||
    join(agentHome(), "server.json")
  );
}

export function cleanupHarnessDiscoveryFile(): void {
  const filePath = defaultHarnessDiscoveryPath();
  try {
    const raw = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as { pid?: unknown };
    if (typeof parsed.pid === "number" && parsed.pid !== process.pid) {
      return;
    }
    unlinkSync(filePath);
  } catch {
    // Missing or already removed discovery file.
  }
}

export async function bootHarnessServer(deps: BootHarnessServerDeps): Promise<HarnessServer | null> {
  perfTraceMark("harness-server-spawn");
  try {
    const started = await startHarnessServer({
      port: process.env.APP_LOCAL_SERVER_PORT
        ? Number(process.env.APP_LOCAL_SERVER_PORT)
        : process.env.APP_HARNESS_PORT
          ? Number(process.env.APP_HARNESS_PORT)
          : 0,
      authToken: await resolveHarnessAuthToken({
        envToken: process.env.APP_LOCAL_SERVER_TOKEN ?? process.env.APP_HARNESS_TOKEN,
      }),
      resumeTokenSecret:
        process.env.APP_LOCAL_SERVER_RESUME_SECRET ??
        process.env.APP_LOCAL_SERVER_TOKEN ??
        process.env.APP_HARNESS_RESUME_SECRET ??
        process.env.APP_HARNESS_TOKEN,
      rpcCachePath:
        process.env.APP_LOCAL_SERVER_RPC_CACHE ??
        process.env.APP_HARNESS_RPC_CACHE ??
        defaultHarnessRpcCachePath(),
      agent: deps.agent as never,
      dispatchRpc: deps.dispatchRpc as never,
      lifecycleJournal: async (sessionId, event) => {
        const context = (deps.agent as { getContext?: () => { get: (key: string) => unknown } | undefined }).getContext?.();
        const appendLifecycleEntry = context?.get("agentHost") as { appendLifecycleEntry?: (id: string, event: unknown) => Promise<string> } | undefined;
        await appendLifecycleEntry?.appendLifecycleEntry?.(sessionId, event);
      },
    });
    setActiveHarnessServer(started.server);
    console.info(`[app-harness] listening at ${started.address.baseUrl}`);

    const harnessFile = defaultHarnessDiscoveryPath();
    try {
      await mkdir(dirname(harnessFile), { recursive: true });
      const payload = {
        baseUrl: started.address.baseUrl,
        url: started.address.baseUrl,
        token:
          started.address.token ??
          process.env.APP_LOCAL_SERVER_TOKEN ??
          process.env.APP_HARNESS_TOKEN ??
          "",
        host: started.address.host,
        port: started.address.port,
        pid: process.pid,
      };
      await writeFile(harnessFile, JSON.stringify(payload, null, 2), { encoding: "utf8", mode: 0o600 });
      console.info(`[local-server] wrote ${harnessFile}`);
    } catch (error) {
      console.error(`[local-server] failed to write ${harnessFile}:`, error);
    }
    return started.server;
  } catch (error) {
    console.error("[local-server] server failed to start:", error);
    return null;
  }
}
