/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { open, readFile, stat } from "node:fs/promises";
import os from "node:os";
import { resolve } from "node:path";
import { Session as InspectorSession } from "node:inspector/promises";
import v8 from "node:v8";
import { resolveActiveCwd, resolveToolPath } from "../fs/workspace/paths";
import { registerGuardedTool } from "../common/toolSafety";

export function registerForensicsTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "logTail",
    label: "Tail and filter log file",
    description: "Read trailing lines of a log file with optional case-insensitive regex filtering.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Log file path" },
        lines: { type: "number", description: "Trailing lines to return (default 100)" },
        pattern: { type: "string", description: "Optional regex filter pattern" },
      },
      required: ["path"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.path);
      const fileInfo = await stat(absPath);
      let raw: string;
      if (fileInfo.size > 4 * 1024 * 1024) {
        const tailBytes = 2 * 1024 * 1024;
        const handle = await open(absPath, "r");
        try {
          const buf = Buffer.alloc(tailBytes);
          const { bytesRead } = await handle.read(buf, 0, tailBytes, Math.max(0, fileInfo.size - tailBytes));
          raw = buf.subarray(0, bytesRead).toString("utf8");
        } finally {
          await handle.close();
        }
      } else {
        raw = await readFile(absPath, "utf8");
      }
      const all = raw.split(/\r?\n/);
      const re = typeof params.pattern === "string" && params.pattern ? new RegExp(params.pattern, "i") : null;
      const filtered = re ? all.filter((l) => re.test(l)) : all;
      const limit = Math.max(1, Math.min(2000, Number(params.lines ?? 100)));
      const tail = filtered.slice(-limit);
      return {
        content: [{ type: "text", text: tail.join("\n") || "(no matching log lines)" }],
        details: { ok: true, totalLines: all.length, matchedLines: filtered.length, returned: tail.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "stackParse",
    label: "Parse and resolve stacktrace",
    description: "Parse Node/V8/Rust/Python stack trace text and verify workspace file paths, lines, and code snippets.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        stacktrace: { type: "string", description: "Raw stack trace text" },
      },
      required: ["stacktrace"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const text = String(params.stacktrace ?? "");
      const re = /(?:at\s+[^\s(]+\s*\(?|File\s+"|-->\s*)?(?:file:\/\/\/)?([A-Za-z]:\\[^:)\r\n"]+|\/[^:)\r\n"]+|[A-Za-z0-9._/-]+\.[a-zA-Z0-9]+):(\d+)(?::(\d+))?/g;
      const frames: Array<{ file: string; line: number; column?: number; existsInWorkspace: boolean; sourceLine?: string }> = [];
      const seen = new Set<string>();
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const rawPath = m[1]!;
        const line = Number(m[2]);
        const col = m[3] ? Number(m[3]) : undefined;
        const abs = resolve(activeCwd, rawPath.replace(/^\/([A-Za-z]:)/, "$1"));
        const key = `${abs}:${line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const exists = existsSync(abs);
        let sourceLine: string | undefined;
        if (exists) {
          try {
            const content = await readFile(abs, "utf8");
            sourceLine = content.split(/\r?\n/)[line - 1]?.trim();
          } catch {
            // Unreadable file
          }
        }
        frames.push({ file: abs, line, ...(col ? { column: col } : {}), existsInWorkspace: exists, ...(sourceLine !== undefined ? { sourceLine } : {}) });
      }
      return {
        content: [{ type: "text", text: frames.length ? JSON.stringify(frames, null, 2) : "No structured file:line frames parsed." }],
        details: { ok: true, count: frames.length, frames },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "cpuProf",
    label: "Capture V8 CPU profile",
    description: "Capture a short V8 CPU sampling profile and report top self-time hotspots.",
    access: "exec",
    timeoutMs: 30_000,
    parameters: {
      type: "object",
      properties: {
        durationMs: { type: "number", description: "Sampling window in ms (100-5000, default 500)" },
      },
    },
    execute: async (_id, params) => {
      const durationMs = Math.max(100, Math.min(5000, Number(params.durationMs ?? 500)));
      const session = new InspectorSession();
      session.connect();
      try {
        await session.post("Profiler.enable");
        await session.post("Profiler.setSamplingInterval", { interval: 200 });
        await session.post("Profiler.start");
        await new Promise((r) => setTimeout(r, durationMs));
        const { profile } = (await session.post("Profiler.stop")) as {
          profile: {
            nodes?: Array<{ id: number; hitCount?: number; callFrame?: { functionName?: string; url?: string; lineNumber?: number } }>;
            samples?: number[];
          };
        };
        const hitCounts = new Map<number, number>();
        for (const nid of profile.samples ?? []) {
          hitCounts.set(nid, (hitCounts.get(nid) ?? 0) + 1);
        }
        const top = (profile.nodes ?? [])
          .map((n) => ({
            fn: n.callFrame?.functionName || "(anonymous)",
            url: n.callFrame?.url || "(internal)",
            line: (n.callFrame?.lineNumber ?? 0) + 1,
            hits: hitCounts.get(n.id) ?? n.hitCount ?? 0,
          }))
          .filter((x) => x.hits > 0)
          .sort((a, b) => b.hits - a.hits)
          .slice(0, 20);
        return {
          content: [{ type: "text", text: JSON.stringify({ durationMs, totalSamples: profile.samples?.length ?? 0, top }, null, 2) }],
          details: { ok: true, totalSamples: profile.samples?.length ?? 0, top },
        };
      } finally {
        session.disconnect();
      }
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "heapSnap",
    label: "Memory & heap stats",
    description: "Inspect process RSS, V8 heap usage, heap spaces, and native array buffer allocations.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async () => {
      const mem = process.memoryUsage();
      const v8Stats = v8.getHeapStatistics();
      const spaces = v8.getHeapSpaceStatistics().map((s) => ({
        name: s.space_name,
        usedMB: Number((s.space_used_size / 1048576).toFixed(2)),
        sizeMB: Number((s.space_size / 1048576).toFixed(2)),
      }));
      const summary = {
        rssMB: Number((mem.rss / 1048576).toFixed(2)),
        heapUsedMB: Number((mem.heapUsed / 1048576).toFixed(2)),
        heapTotalMB: Number((mem.heapTotal / 1048576).toFixed(2)),
        externalMB: Number((mem.external / 1048576).toFixed(2)),
        heapSizeLimitMB: Number((v8Stats.heap_size_limit / 1048576).toFixed(2)),
        spaces,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
        details: { ok: true, ...summary },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "httpProbe",
    label: "Probe HTTP endpoint",
    description: "Measure HTTP/HTTPS endpoint reachability, status, headers, and response latency.",
    access: "network",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "http:// or https:// endpoint URL" },
        method: { type: "string", enum: ["GET", "HEAD", "OPTIONS"], description: "HTTP probe method (default GET)" },
        timeoutMs: { type: "number", description: "Timeout in ms (default 8000)" },
      },
      required: ["url"],
    },
    execute: async (_id, params) => {
      const url = String(params.url ?? "").trim();
      const method = params.method === "HEAD" || params.method === "OPTIONS" ? params.method : "GET";
      const timeoutMs = Math.max(500, Math.min(30_000, Number(params.timeoutMs ?? 8_000)));
      const t0 = performance.now();
      const res = await fetch(url, { method, signal: AbortSignal.timeout(timeoutMs) });
      const body = method === "HEAD" ? "" : (await res.text()).slice(0, 1000);
      const latencyMs = Number((performance.now() - t0).toFixed(1));
      const info = {
        url,
        method,
        status: res.status,
        statusText: res.statusText,
        latencyMs,
        contentType: res.headers.get("content-type"),
        preview: body,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(info, null, 2) }],
        details: { ok: res.ok, ...info },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "crashBundle",
    label: "Collect runtime diagnostic bundle",
    description: "Collect OS, Node/Electron versions, CPU/RAM load, and workspace health into one diagnostic JSON.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async () => {
      const bundle = {
        collectedAt: new Date().toISOString(),
        cwd: baseCwd,
        platform: process.platform,
        arch: process.arch,
        versions: process.versions,
        uptimeSeconds: Math.round(process.uptime()),
        osTotalMemMB: Math.round(os.totalmem() / 1048576),
        osFreeMemMB: Math.round(os.freemem() / 1048576),
        cpuCount: os.cpus().length,
        heapUsedMB: Number((process.memoryUsage().heapUsed / 1048576).toFixed(2)),
      };
      return {
        content: [{ type: "text", text: JSON.stringify(bundle, null, 2) }],
        details: { ok: true, ...bundle },
      };
    },
  });
}
