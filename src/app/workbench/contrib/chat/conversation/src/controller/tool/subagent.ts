/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolCallView } from "@app/state/sessionStore";

export interface SubagentWorker {
  id: string;
  label: string;
  role?: string;
  goal?: string;
  status?: string;
  output?: string;
  dependsOn?: string[];
}

export interface SubagentSpec {
  kind: "single" | "batch" | "swarm" | "multi" | "agent" | "browser" | "computer" | "team" | "inspect";
  description: string;
  agentName?: string;
  workers: SubagentWorker[];
}

export interface SubagentResult {
  ok?: boolean;
  counts?: Record<string, number>;
  workers: SubagentWorker[];
  output?: string;
}

const EXCLUDED_SUBAGENT_KINDS = /^(searchsubagent|executionsubagent)$/i;
const SUBAGENT_RUN_KINDS = /^(subrun|swarmrun|multiagent|batchtask|teamspawn|teamshutdown|teammessage|teamlist|teamtasks|subwait|agentcatalog|computeruse|task|subagent|delegate)$/i;
const BROWSER_AGENT_KINDS = /^(browseragent|chromeagent|externalbrowser)$/i;

function kindOf(kind: string | undefined): string {
  return String(kind ?? "").trim();
}

export function isSubagentToolKind(kind: string | undefined): boolean {
  const k = kindOf(kind);
  if (!k || EXCLUDED_SUBAGENT_KINDS.test(k)) return false;
  if (BROWSER_AGENT_KINDS.test(k)) return true;
  if (SUBAGENT_RUN_KINDS.test(k)) return true;
  return /subagent/i.test(k) && !/^browser/i.test(k);
}

export function isSubagentRunToolKind(kind: string | undefined): boolean {
  const k = kindOf(kind);
  if (!k || EXCLUDED_SUBAGENT_KINDS.test(k) || BROWSER_AGENT_KINDS.test(k)) return false;
  return SUBAGENT_RUN_KINDS.test(k) || /subagent/i.test(k);
}

export function subagentVerb(kind: string | undefined, isActive: boolean, isFailed: boolean): string {
  const k = kindOf(kind).toLowerCase();
  const pick = (active: string, failed: string, done: string) => (isActive ? active : isFailed ? failed : done);
  switch (k) {
    case "subrun":
    case "subagent":
    case "task":
    case "delegate":
      return pick("Running subagent", "Subagent failed", "Ran subagent");
    case "swarmrun":
      return pick("Running agent swarm", "Agent swarm failed", "Ran agent swarm");
    case "multiagent":
      return pick("Running subagents", "Subagents failed", "Ran subagents");
    case "batchtask":
      return pick("Running subagent batch", "Subagent batch failed", "Ran subagent batch");
    case "computeruse":
      return pick("Using computer", "Computer agent failed", "Used computer");
    case "teamspawn":
      return pick("Spawning teammate", "Teammate failed to start", "Spawned teammate");
    case "teamshutdown":
      return pick("Stopping team", "Team stop failed", "Stopped team");
    case "teammessage":
      return pick("Messaging team", "Team message failed", "Messaged team");
    case "teamlist":
      return pick("Checking team", "Team check failed", "Checked team");
    case "teamtasks":
      return pick("Updating team tasks", "Team task update failed", "Updated team tasks");
    case "subwait":
      return pick("Checking subagents", "Subagent check failed", "Checked subagents");
    case "agentcatalog":
      return pick("Listing agents", "Agent list failed", "Listed agents");
    default:
      return pick("Delegating", "Delegation failed", "Delegated");
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function asStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  return list.length > 0 ? list : undefined;
}

function classifySpecKind(kind: string): SubagentSpec["kind"] {
  const k = kindOf(kind).toLowerCase();
  if (k === "batchtask") return "batch";
  if (k === "multiagent") return "multi";
  if (k === "swarmrun") return "swarm";
  if (k === "subrun") return "single";
  if (k === "computeruse") return "computer";
  if (BROWSER_AGENT_KINDS.test(k) || k.startsWith("browser")) return "browser";
  if (k.startsWith("team")) return "team";
  if (k === "subwait" || k === "agentcatalog") return "inspect";
  return "single";
}

export function parseSubagentSpec(kind: string | undefined, rawInput: unknown): SubagentSpec {
  const k = kindOf(kind);
  const raw = asRecord(rawInput) ?? {};
  const specKind = classifySpecKind(k);
  const workers: SubagentWorker[] = [];

  if (specKind === "batch" && Array.isArray(raw.tasks)) {
    raw.tasks.forEach((item, index) => {
      const task = asRecord(item) ?? {};
      const id = asText(task.id) || `task-${index + 1}`;
      const role = asText(task.role) || asText(task.agent);
      workers.push({
        id,
        label: role || id,
        ...(role ? { role } : {}),
        goal: asText(task.goal) || asText(task.description),
        ...(asStringList(task.dependsOn) ? { dependsOn: asStringList(task.dependsOn) } : {}),
      });
    });
  } else if (specKind === "multi" && Array.isArray(raw.agents)) {
    raw.agents.forEach((item, index) => {
      const agent = asRecord(item) ?? {};
      const role = asText(agent.agent) || asText(agent.role) || `agent-${index + 1}`;
      workers.push({
        id: `a${index + 1}-${role}`,
        label: role,
        role,
        goal: asText(agent.task) || asText(agent.description),
      });
    });
  } else if (specKind === "swarm" && Array.isArray(raw.workers)) {
    raw.workers.forEach((item, index) => {
      const worker = asRecord(item) ?? {};
      const role = asText(worker.role) || asText(worker.agent) || `worker-${index + 1}`;
      workers.push({
        id: asText(worker.id) || `sw${index + 1}-${role}`,
        label: role,
        role,
        goal: asText(worker.goal) || asText(worker.task),
      });
    });
  } else if (specKind === "single" || specKind === "team" || specKind === "agent") {
    const goal =
      asText(raw.goal) ||
      asText(raw.prompt) ||
      asText(raw.task) ||
      asText(raw.description) ||
      asText(raw.query) ||
      asText(raw.message);
    const label =
      asText(raw.agent) ||
      asText(raw.agentType) ||
      asText(raw.subagent_type) ||
      asText(raw.subagentType) ||
      asText(raw.role) ||
      asText(raw.name);
    if (goal || label) {
      workers.push({
        id: asText(raw.id) || "sub-1",
        label: label || "subagent",
        ...(label ? { role: label } : {}),
        ...(goal ? { goal } : {}),
      });
    }
  }

  let description = "";
  if (specKind === "batch" || specKind === "multi") {
    const labels = workers.map((worker) => worker.role || worker.label).filter(Boolean);
    if (workers.length === 1) {
      description = workers[0]?.goal || labels[0] || asText(raw.goal);
    } else if (workers.length > 1) {
      description = `${workers.length} subagents · ${labels.slice(0, 4).join(", ")}${labels.length > 4 ? "…" : ""}`;
    }
  }
  if (!description) {
    description =
      asText(raw.description) ||
      asText(raw.goal) ||
      asText(raw.query) ||
      asText(raw.prompt) ||
      asText(raw.task) ||
      asText(raw.url) ||
      asText(raw.message) ||
      asText(raw.role) ||
      asText(raw.name) ||
      asText(raw.teamId) ||
      "";
  }

  const agentName =
    specKind === "computer"
      ? "computerUse"
      : specKind === "browser"
        ? k
        : asText(raw.agent) ||
          asText(raw.agentType) ||
          asText(raw.subagent_type) ||
          asText(raw.subagentType) ||
          (specKind === "team" ? asText(raw.role) || asText(raw.name) : "") ||
          undefined;

  return {
    kind: specKind,
    description: description.slice(0, 160),
    ...(agentName ? { agentName } : {}),
    workers,
  };
}

export function extractSubagentResult(tc: ToolCallView): SubagentResult {
  const texts = (tc.content ?? [])
    .filter((part): part is { type: "text"; text: string } => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text.trim())
    .filter(Boolean);
  let parsed: Record<string, unknown> | undefined;
  for (let index = texts.length - 1; index >= 0; index--) {
    try {
      const candidate = JSON.parse(texts[index]!) as unknown;
      const record = asRecord(candidate);
      if (record) {
        parsed = record;
        break;
      }
    } catch {
      // ignore non-JSON chunks
    }
  }
  if (!parsed) return { workers: [] };

  const result: SubagentResult = { workers: [] };
  if (typeof parsed.ok === "boolean") result.ok = parsed.ok;
  const counts = asRecord(parsed.counts);
  if (counts) {
    const normalized: Record<string, number> = {};
    for (const [key, value] of Object.entries(counts)) {
      if (typeof value === "number") normalized[key] = value;
    }
    result.counts = normalized;
  }
  if (typeof parsed.output === "string") result.output = parsed.output;

  const workersRaw = Array.isArray(parsed.workers) ? parsed.workers : undefined;
  const resultsRaw = asRecord(parsed.results);
  if (workersRaw) {
    workersRaw.forEach((item, index) => {
      const worker = asRecord(item) ?? {};
      const role = asText(worker.role) || asText(worker.agent) || `worker-${index + 1}`;
      result.workers.push({
        id: asText(worker.id) || `worker-${index + 1}`,
        label: role,
        role,
        status: asText(worker.status) || undefined,
        ...(typeof worker.output === "string" ? { output: worker.output } : {}),
      });
    });
  } else if (resultsRaw) {
    for (const [key, value] of Object.entries(resultsRaw)) {
      const worker = asRecord(value) ?? {};
      const agent = asText(worker.agent);
      result.workers.push({
        id: key,
        label: agent || key,
        ...(agent ? { role: agent } : {}),
        status: asText(worker.status) || undefined,
        ...(typeof worker.output === "string" ? { output: worker.output } : {}),
      });
    }
  } else if (typeof parsed.status === "string") {
    const agent = asText(parsed.agent);
    const worker: SubagentWorker = {
      id: asText(parsed.taskId) || "sub-1",
      label: agent || "subagent",
      ...(agent ? { role: agent } : {}),
      status: parsed.status,
      ...(typeof parsed.output === "string" ? { output: parsed.output } : {}),
    };
    result.workers.push(worker);
    if (!result.output && typeof parsed.output === "string") result.output = parsed.output;
  }
  return result;
}

export function mergeSubagentWorkers(
  specWorkers: readonly SubagentWorker[],
  resultWorkers: readonly SubagentWorker[],
): SubagentWorker[] {
  if (resultWorkers.length === 0) return specWorkers.map((worker) => ({ ...worker }));
  if (specWorkers.length === 0) return resultWorkers.map((worker) => ({ ...worker }));
  const resultById = new Map(resultWorkers.map((worker) => [worker.id, worker]));
  const matched = new Set<string>();
  const merged: SubagentWorker[] = specWorkers.map((worker) => {
    const result = resultById.get(worker.id);
    if (!result) return { ...worker };
    matched.add(worker.id);
    return {
      ...worker,
      ...result,
      label: result.label || worker.label,
      goal: worker.goal || result.goal,
    };
  });
  for (const worker of resultWorkers) {
    if (!matched.has(worker.id) && !merged.some((item) => item.id === worker.id)) {
      merged.push({ ...worker });
    }
  }
  return merged;
}

export function normalizeSubagentStatus(status: string | undefined): {
  key: "running" | "completed" | "failed" | "cancelled" | "pending";
  label: string;
} {
  const s = (status ?? "").toLowerCase();
  if (s === "running" || s === "in_progress" || s === "started") return { key: "running", label: "Running" };
  if (s === "completed" || s === "done" || s === "success") return { key: "completed", label: "Completed" };
  if (s === "failed" || s === "error") return { key: "failed", label: "Failed" };
  if (s === "cancelled" || s === "canceled" || s === "killed") return { key: "cancelled", label: "Cancelled" };
  return { key: "pending", label: "Not started" };
}
