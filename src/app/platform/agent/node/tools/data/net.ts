/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { getAgentRuntimeConfig } from "../../agent/agentRuntimeConfig";
import { isFetchUrlAllowed } from "../../agent/agentRuntimePolicy";
import { registerGuardedTool } from "../common/toolSafety";

function isBlockedPrivateHttpUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return true;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const checkHost = host.match(/^::ffff:(.+)$/i)?.[1] ?? host;
    return (
      checkHost === "localhost" ||
      checkHost.endsWith(".localhost") ||
      checkHost === "metadata.google.internal" ||
      checkHost === "::1" ||
      checkHost === "0.0.0.0" ||
      /^0x[0-9a-f]+$/i.test(checkHost) ||
      /^\d+$/.test(checkHost) ||
      /^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(checkHost) ||
      /^fe80:/i.test(checkHost) ||
      /^f[cd]/i.test(checkHost)
    );
  } catch {
    return true;
  }
}

async function safeFetch(url: string, init: RequestInit): Promise<Response> {
  const cfg = getAgentRuntimeConfig();
  if (!cfg.webFetchEnabled) {
    throw new Error("Network fetch is disabled in Agents Settings.");
  }
  let currentUrl = url;
  for (let hop = 0; hop <= 5; hop += 1) {
    if (!isFetchUrlAllowed(currentUrl, cfg) || isBlockedPrivateHttpUrl(currentUrl)) {
      throw new Error(`Blocked unsafe or disallowed URL: ${currentUrl}`);
    }
    const res = await fetch(currentUrl, { ...init, redirect: "manual" });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location || hop === 5) return res;
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    return res;
  }
  throw new Error("Too many redirects");
}

const RX_TIMEOUT_MS = 250;
const RX_MAX_PATTERN_CHARS = 1000;
const RX_MAX_INPUTS = 50;
const RX_MAX_INPUT_CHARS = 100_000;
const RX_SCRIPT = `
const re = new RegExp(source, flags);
const matches = [];
if (flags.includes("g") || flags.includes("y")) {
  let m;
  let guard = 0;
  while ((m = re.exec(input)) !== null) {
    matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
    if (m[0].length === 0) re.lastIndex += 1;
    if (++guard >= 10000) break;
  }
} else {
  const m = re.exec(input);
  if (m) matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
}
result = matches;
`;

function parseCronField(field: string, min: number, max: number): Set<number> {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const [rangePart, stepStr] = part.split("/");
    const step = stepStr ? Number(stepStr) : 1;
    if (!Number.isInteger(step) || step <= 0) throw new Error(`Invalid cron step '${part}'`);
    let start = min;
    let end = max;
    if (rangePart !== "*") {
      if (rangePart!.includes("-")) {
        const [a, b] = rangePart!.split("-").map(Number);
        if (!Number.isInteger(a) || !Number.isInteger(b)) throw new Error(`Invalid cron range '${part}'`);
        start = a!;
        end = b!;
      } else {
        const single = Number(rangePart);
        if (!Number.isInteger(single)) throw new Error(`Invalid cron value '${part}'`);
        start = single;
        end = single;
      }
    }
    if (start < min || end > max || start > end) throw new Error(`Cron field out of bounds [${min}-${max}]: '${part}'`);
    for (let v = start; v <= end; v += step) out.add(v);
  }
  return out;
}

function nextCronRuns(expr: string, count: number): string[] {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error("Cron expression must have exactly 5 fields: min hour dom month dow");
  const mins = parseCronField(parts[0]!, 0, 59);
  const hours = parseCronField(parts[1]!, 0, 23);
  const doms = parseCronField(parts[2]!, 1, 31);
  const months = parseCronField(parts[3]!, 1, 12);
  const dows = parseCronField(parts[4]!, 0, 7);
  if (dows.has(7)) {
    dows.delete(7);
    dows.add(0);
  }
  // Standard cron: when both day-of-month and day-of-week are restricted, either may match.
  const domRestricted = parts[2] !== "*";
  const dowRestricted = parts[4] !== "*";

  const runs: string[] = [];
  const cursor = new Date();
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);
  const maxIterations = 525_600; // 1 year in minutes

  for (let i = 0; i < maxIterations && runs.length < count; i += 1) {
    const domMatch = doms.has(cursor.getDate());
    const dowMatch = dows.has(cursor.getDay());
    const dayMatch = domRestricted && dowRestricted ? domMatch || dowMatch : domMatch && dowMatch;
    if (
      mins.has(cursor.getMinutes()) &&
      hours.has(cursor.getHours()) &&
      months.has(cursor.getMonth() + 1) &&
      dayMatch
    ) {
      runs.push(cursor.toISOString());
    }
    cursor.setMinutes(cursor.getMinutes() + 1);
  }
  return runs;
}

export function registerNetAndUtilityTools(ninsorAgent: ExtensionAPI): void {
  registerGuardedTool(ninsorAgent, {
    name: "apiCall",
    label: "HTTP/REST API request",
    description: "Send an HTTP/REST request (GET/POST/PUT/PATCH/DELETE) with optional headers and JSON/text body.",
    access: "network",
    timeoutMs: 30_000,
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target HTTP/HTTPS URL" },
        method: { type: "string", description: "HTTP method (default GET)" },
        headers: { type: "object", description: "Optional HTTP headers map" },
        body: { description: "Optional request body string or JSON object" },
      },
      required: ["url"],
    },
    execute: async (_id, params, signal) => {
      const url = String(params.url ?? "").trim();
      const method = String(params.method ?? "GET").toUpperCase();
      const headers: Record<string, string> = {};
      if (params.headers && typeof params.headers === "object") {
        for (const [k, v] of Object.entries(params.headers)) headers[k] = String(v);
      }
      let body: string | undefined;
      if (params.body !== undefined && method !== "GET" && method !== "HEAD") {
        body = typeof params.body === "string" ? params.body : JSON.stringify(params.body);
        if (!headers["Content-Type"] && !headers["content-type"] && typeof params.body !== "string") {
          headers["Content-Type"] = "application/json";
        }
      }
      const t0 = performance.now();
      const res = await safeFetch(url, { method, headers, body, signal });
      const text = await res.text();
      return {
        content: [
          {
            type: "text",
            text: `HTTP ${res.status} ${res.statusText} (${Math.round(performance.now() - t0)}ms)\n${text}`,
          },
        ],
        details: { ok: res.ok, status: res.status, statusText: res.statusText },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "gqlCall",
    label: "Execute GraphQL query",
    description: "Execute a GraphQL query/mutation or introspection query against a GraphQL endpoint.",
    access: "network",
    timeoutMs: 30_000,
    parameters: {
      type: "object",
      properties: {
        endpoint: { type: "string", description: "GraphQL HTTP endpoint URL" },
        query: { type: "string", description: "GraphQL query or introspection document" },
        variables: { type: "object", description: "Optional GraphQL variables object" },
        headers: { type: "object", description: "Optional HTTP headers" },
      },
      required: ["endpoint", "query"],
    },
    execute: async (_id, params, signal) => {
      const endpoint = String(params.endpoint ?? "").trim();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (params.headers && typeof params.headers === "object") {
        for (const [k, v] of Object.entries(params.headers)) headers[k] = String(v);
      }
      const res = await safeFetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({ query: String(params.query), variables: params.variables ?? {} }),
        signal,
      });
      const text = await res.text();
      return {
        content: [{ type: "text", text: `HTTP ${res.status}\n${text}` }],
        details: { ok: res.ok, status: res.status },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "rxTest",
    label: "Test regular expression",
    description: "Test a regular expression pattern and flags against input strings and inspect capture groups.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Regular expression pattern" },
        flags: { type: "string", description: "Optional RegExp flags e.g. 'gi'" },
        inputs: { type: "array", items: { type: "string" }, description: "Sample strings to test" },
      },
      required: ["pattern", "inputs"],
    },
    execute: async (_id, params) => {
      const pattern = String(params.pattern ?? "");
      if (pattern.length > RX_MAX_PATTERN_CHARS) {
        throw new Error(`Regex pattern exceeds ${RX_MAX_PATTERN_CHARS} characters.`);
      }
      const flags = typeof params.flags === "string" ? params.flags : "g";
      // Validates the pattern and flags up front (throws SyntaxError on invalid input).
      new RegExp(pattern, flags);
      const inputs = (Array.isArray(params.inputs) ? params.inputs.map(String) : [])
        .slice(0, RX_MAX_INPUTS)
        .map((input) => (input.length > RX_MAX_INPUT_CHARS ? input.slice(0, RX_MAX_INPUT_CHARS) : input));
      const results = inputs.map((input) => {
        const sandbox: { input: string; source: string; flags: string; result: unknown } = {
          input,
          source: pattern,
          flags,
          result: null,
        };
        try {
          vm.runInNewContext(RX_SCRIPT, sandbox, { timeout: RX_TIMEOUT_MS });
        } catch {
          throw new Error(`Regex execution exceeded ${RX_TIMEOUT_MS}ms (possible catastrophic backtracking).`);
        }
        const matches = Array.isArray(sandbox.result) ? sandbox.result : [];
        return { input, matched: matches.length > 0, matches };
      });
      return {
        content: [{ type: "text", text: JSON.stringify(results, null, 2) }],
        details: { ok: true, count: results.length, results },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "cronNext",
    label: "Validate cron & next runs",
    description: "Validate a 5-field cron schedule expression and compute its next N trigger timestamps.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        expression: { type: "string", description: "5-field cron string e.g. '*/15 * * * *'" },
        count: { type: "number", description: "Number of upcoming triggers to compute (1-20, default 5)" },
      },
      required: ["expression"],
    },
    execute: async (_id, params) => {
      const rawCount = Number(params.count ?? 5);
      const count = Number.isFinite(rawCount) ? Math.max(1, Math.min(20, Math.floor(rawCount))) : 5;
      const expression = String(params.expression ?? "");
      const nextTriggers = nextCronRuns(expression, count);
      return {
        content: [{ type: "text", text: JSON.stringify({ valid: true, expression, nextTriggers }, null, 2) }],
        details: { ok: true, valid: true, nextTriggers },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "sshCheck",
    label: "Check SSH host & config",
    description: "Inspect ~/.ssh/config hosts and optionally probe TCP reachability on an SSH port (default 22).",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        host: { type: "string", description: "Optional hostname/IP to test TCP reachability" },
        port: { type: "number", description: "SSH port (default 22)" },
      },
    },
    execute: async (_id, params) => {
      const configPath = join(os.homedir(), ".ssh", "config");
      const configuredHosts: string[] = [];
      if (existsSync(configPath)) {
        const raw = await readFile(configPath, "utf8");
        for (const line of raw.split(/\r?\n/)) {
          const m = /^\s*Host\s+(.+)$/i.exec(line);
          if (m) configuredHosts.push(m[1]!.trim());
        }
      }
      let reachability: { host: string; port: number; reachable: boolean } | undefined;
      if (typeof params.host === "string" && params.host.trim()) {
        const host = params.host.trim();
        const port = Math.floor(Number(params.port ?? 22));
        const reachable = await new Promise<boolean>((resolvePromise) => {
          const sock = net.createConnection({ host, port });
          sock.setTimeout(2500);
          sock.once("connect", () => {
            sock.destroy();
            resolvePromise(true);
          });
          sock.once("timeout", () => {
            sock.destroy();
            resolvePromise(false);
          });
          sock.once("error", () => {
            sock.destroy();
            resolvePromise(false);
          });
        });
        reachability = { host, port, reachable };
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ configuredHosts, ...(reachability ? { reachability } : {}) }, null, 2) }],
        details: { ok: true, configuredHosts, ...(reachability ? { reachability } : {}) },
      };
    },
  });
}
