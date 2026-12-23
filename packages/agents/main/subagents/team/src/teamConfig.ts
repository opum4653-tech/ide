/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import { agentRoot, readJson } from "../../../../../../src/app/code/electronMain/host/piResources/shared";

export const AGENT_TEAMS_ENV = "NINSOR_EXPERIMENTAL_AGENT_TEAMS";
export const DEFAULT_MAX_TEAMMATES = 8;
export const HARD_MAX_TEAMMATES = 16;

export interface AgentTeamsSettings {
  enabled: boolean;
  maxTeammates: number;
  allowedModels: string[];
  source: "env" | "setting" | "default";
}

export interface TeammateModelChoice {
  provider?: string;
  model?: string;
  source: "spawn" | "preset" | "default" | "lead";
}

function clampMaxTeammates(raw: unknown): number {
  const n = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : DEFAULT_MAX_TEAMMATES;
  return Math.max(1, Math.min(HARD_MAX_TEAMMATES, n));
}

function normalizeModelList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function readExperimental(settings: Record<string, unknown>): Record<string, unknown> {
  const value = settings.experimental;
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

/** Resolve Agent Teams opt-in from env or user settings. Default is off. */
export async function resolveAgentTeamsSettings(): Promise<AgentTeamsSettings> {
  const envValue = (process.env[AGENT_TEAMS_ENV] ?? "").trim().toLowerCase();
  const settings = await readJson<Record<string, unknown>>(join(agentRoot(), "settings.json"), {});
  const experimental = readExperimental(settings);
  const flat = (key: string): unknown => experimental[key] ?? settings[`experimental.${key}`];
  const all = { ...experimental, ...settings };
  const flag = flat("agentTeams") ?? settings.agentTeams;
  const envEnabled = envValue === "1" || envValue === "true";
  const enabled = envEnabled || flag === true || flag === "true" || flag === "1";
  return {
    enabled,
    maxTeammates: clampMaxTeammates(flat("agentTeamsMaxTeammates") ?? all.agentTeamsMaxTeammates),
    allowedModels: normalizeModelList(flat("agentTeamsAllowedModels") ?? all.agentTeamsAllowedModels),
    source: envEnabled ? "env" : flag !== undefined ? "setting" : "default",
  };
}

export async function isAgentTeamsEnabled(): Promise<boolean> {
  return (await resolveAgentTeamsSettings()).enabled;
}

export function teamDisabledMessage(): string {
  return `Agent Teams is disabled. Enable it with setting "experimental.agentTeams": true in user settings or set ${AGENT_TEAMS_ENV}=1.`;
}

function candidate(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeModelKey(value: string): string {
  return value.trim().toLowerCase();
}

function assertAllowed(modelValue: string, allowedModels: readonly string[]): void {
  if (allowedModels.length === 0) return;
  const key = normalizeModelKey(modelValue);
  const bare = key.includes("/") ? key.slice(key.indexOf("/") + 1) : key;
  if (!allowedModels.includes(key) && !allowedModels.includes(bare)) {
    throw new Error(`Model '${modelValue}' is not in the allowed model list for Agent Teams.`);
  }
}

/**
 * Teammate model order: spawn prompt model > subagent definition model >
 * default subagent model env > lead model. Every candidate is checked against
 * the allowed-model list before it is used.
 */
export function resolveTeammateModelChoice(input: {
  spawnModel?: string;
  presetModel?: string;
  leadModel?: string;
  allowedModels?: readonly string[];
}): TeammateModelChoice {
  const allowed = input.allowedModels ?? [];
  const candidates: Array<{ value: string; source: TeammateModelChoice["source"] }> = [
    { value: candidate(input.spawnModel), source: "spawn" },
    { value: candidate(input.presetModel), source: "preset" },
    { value: candidate(process.env.NINSOR_SUBAGENT_DEFAULT_MODEL), source: "default" },
    { value: candidate(input.leadModel), source: "lead" },
  ];
  const picked = candidates.find((entry) => entry.value.length > 0);
  if (!picked) return { source: "lead" };
  assertAllowed(picked.value, allowed);
  if (picked.source === "lead") return { model: picked.value, source: "lead" };
  const slash = picked.value.indexOf("/");
  if (slash > 0) {
    return {
      provider: picked.value.slice(0, slash),
      model: picked.value.slice(slash + 1),
      source: picked.source,
    };
  }
  return { model: picked.value, source: picked.source };
}

export function normalizeTeammateName(raw: string): string {
  const name = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (!name || name === "lead") throw new Error("Teammate name must be 1-32 lowercase letters, digits, or dashes, and cannot be 'lead'.");
  return name;
}
