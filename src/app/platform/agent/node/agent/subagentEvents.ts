/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const SUBAGENT_TOOL_NAME = /^(subRun|swarmRun|multiAgent|batchTask|teamSpawn)$|subagent|team[_-]member|agent[_-]runner/i;

export function isSubagentToolName(name: string): boolean {
  return name === "computerUse" || SUBAGENT_TOOL_NAME.test(name);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function cleanSubagentText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function extractSubagentDescription(args: unknown): string {
  const obj = asRecord(args);
  if (!obj) return "";
  const direct =
    cleanSubagentText(obj.description) ||
    cleanSubagentText(obj.goal) ||
    cleanSubagentText(obj.query) ||
    cleanSubagentText(obj.prompt) ||
    cleanSubagentText(obj.task) ||
    cleanSubagentText(obj.taskPrompt) ||
    cleanSubagentText(obj.instruction);
  if (direct) return direct.slice(0, 140);
  if (Array.isArray(obj.tasks)) {
    const labels = obj.tasks
      .map((item) => {
        const task = asRecord(item);
        return cleanSubagentText(task?.role) || cleanSubagentText(task?.id);
      })
      .filter(Boolean);
    if (labels.length > 1) return `${labels.length} subagents: ${labels.slice(0, 4).join(", ")}`.slice(0, 140);
    const firstGoal = cleanSubagentText(asRecord(obj.tasks[0])?.goal);
    if (firstGoal) return firstGoal.slice(0, 140);
    return labels[0]?.slice(0, 140) ?? "";
  }
  if (Array.isArray(obj.agents)) {
    const labels = obj.agents
      .map((item) => {
        const agent = asRecord(item);
        return cleanSubagentText(agent?.agent) || cleanSubagentText(agent?.role);
      })
      .filter(Boolean);
    if (labels.length > 0) return `${labels.length} subagents: ${labels.slice(0, 4).join(", ")}`.slice(0, 140);
  }
  return (
    cleanSubagentText(obj.name) ||
    cleanSubagentText(obj.role) ||
    cleanSubagentText(obj.message) ||
    cleanSubagentText(obj.url) ||
    ""
  ).slice(0, 140);
}

export function extractSubagentProgress(partialResult: unknown): string {
  if (typeof partialResult === "string") return cleanSubagentText(partialResult).slice(0, 180);
  const obj = asRecord(partialResult);
  if (!obj) return "";
  if (Array.isArray(obj.content)) {
    const text = obj.content
      .map((item) => cleanSubagentText(asRecord(item)?.text))
      .filter(Boolean)
      .join(" · ");
    if (text) return text.slice(0, 180);
  }
  return (
    cleanSubagentText(obj.text) ||
    cleanSubagentText(obj.progress) ||
    cleanSubagentText(obj.output)
  ).slice(0, 180);
}
