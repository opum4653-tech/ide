/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { TeamRunner } from "./service";
import { getBrainStorage } from "../../brain/runtimeStore";
import { SignalLane } from "../../brain/signals/signalLane";
import { scrubSecretsFromText } from "../../tools/guard/security/secretScrubber";
import { getSubagentHostRuntime } from "../common/runtime";
import { buildSubagentGoal, listSubagentPresets, type SubagentPreset } from "../common/agentCatalog";
import { createTeamRunner, isTeamRunnerInstalled } from "../orchestration/team";
import {
  normalizeTeammateName,
  resolveAgentTeamsSettings,
  resolveTeammateModelChoice,
  teamDisabledMessage,
} from "./teamConfig";
import {
  addTeamMember,
  createTeam,
  findTeamByLead,
  readTeam,
  removeTeamFiles,
  sendTeamMessage,
  updateTeam,
  updateTeamMember,
  type TeamMemberRecord,
  type TeamRecord,
} from "./teamStore";

interface ActiveRun {
  controller: AbortController;
  promise: Promise<void>;
}

const activeRuns = new Map<string, Map<string, ActiveRun>>();
let runnerFactoryOverride: ((cwd: string) => TeamRunner | null) | null = null;

export function __setTeamRunnerFactoryForTest(factory: ((cwd: string) => TeamRunner | null) | null): void {
  runnerFactoryOverride = factory;
}

function scrub(text: string): string {
  return scrubSecretsFromText(text).text;
}

function defaultRunnerFactory(cwd: string): TeamRunner | null {
  if (!isTeamRunnerInstalled()) return null;
  const host = getSubagentHostRuntime();
  if (!host.state.modelRuntime || !host.state.model) return null;
  return createTeamRunner(host.state.modelRuntime, cwd, () => host.state.model as never);
}

async function deliverTeamSignal(threadId: string, tagName: string, contents: string, metadata?: Record<string, unknown>): Promise<void> {
  try {
    const bundle = await getBrainStorage();
    const lane = new SignalLane(bundle.signals);
    await lane.sendSignal({
      threadId,
      category: "reactive",
      transient: true,
      tagName,
      contents: scrub(contents).slice(0, 2000),
      ...(metadata ? { metadata } : {}),
    });
  } catch {
    // Signal delivery is best-effort; mailbox remains the source of truth.
  }
}

export async function resolvePreset(cwd: string, presetId: string): Promise<SubagentPreset> {
  const key = presetId.trim().toLowerCase();
  if (!key) throw new Error("'agent' (subagent preset id) is required. Use agentCatalog to list presets.");
  const presets = await listSubagentPresets(cwd);
  const found = presets.find((preset) => preset.id.toLowerCase() === key);
  if (!found) {
    throw new Error(`Unknown agent '${presetId}'. Known agents: ${presets.map((p) => p.id).join(", ")}`);
  }
  return found;
}

export interface SpawnTeammateInput {
  leadSessionId: string;
  baseCwd: string;
  cwd?: string;
  presetId: string;
  task: string;
  name?: string;
  model?: string;
  teamId?: string;
}

export async function spawnTeammate(input: SpawnTeammateInput): Promise<{ team: TeamRecord; member: TeamMemberRecord }> {
  const settings = await resolveAgentTeamsSettings();
  if (!settings.enabled) throw new Error(teamDisabledMessage());
  const leadSessionId = input.leadSessionId.trim();
  if (!leadSessionId) throw new Error("A lead session is required to start an Agent Team.");
  const task = input.task.trim();
  if (!task) throw new Error("'task' is required.");
  const cwd = (input.cwd ?? input.baseCwd).trim() || input.baseCwd;
  const preset = await resolvePreset(cwd, input.presetId);

  let team: TeamRecord;
  if (input.teamId) {
    const found = await readTeam(input.teamId);
    if (!found) throw new Error(`Team not found: ${input.teamId}`);
    if (found.leadSessionId !== leadSessionId) throw new Error("Only the team lead can add teammates to this team.");
    if (found.status !== "active") throw new Error(`Team ${found.id} is shut down.`);
    team = found;
  } else {
    team = (await findTeamByLead(leadSessionId)) ?? (await createTeam({
      leadSessionId,
      goal: task.slice(0, 400),
      maxTeammates: settings.maxTeammates,
    }));
  }

  const requestedName = input.name?.trim() ? normalizeTeammateName(input.name) : `${preset.id}-${team.members.length + 1}`;
  const existingNames = new Set(team.members.map((m) => m.name));
  let name = requestedName;
  if (existingNames.has(name)) {
    if (input.name?.trim()) throw new Error(`Teammate '${name}' already exists in team ${team.id}.`);
    let suffix = 2;
    while (existingNames.has(`${requestedName}-${suffix}`)) suffix += 1;
    name = `${requestedName}-${suffix}`;
  }

  const host = getSubagentHostRuntime();
  const leadModel = host.state.model ? `${(host.state.model as { provider?: string }).provider ?? ""}/${(host.state.model as { id?: string }).id ?? ""}` : "";
  const modelChoice = resolveTeammateModelChoice({
    spawnModel: input.model,
    presetModel: preset.model,
    leadModel: leadModel.startsWith("/") ? "" : leadModel,
    allowedModels: settings.allowedModels,
  });
  const runner = runnerFactoryOverride ? runnerFactoryOverride(cwd) : defaultRunnerFactory(cwd);
  if (!runner) throw new Error("Canonical team runner unavailable (no active model or runner not installed).");

  const startedAt = Date.now();
  const member: TeamMemberRecord = {
    name,
    role: preset.role,
    presetId: preset.id,
    readOnly: preset.readOnly,
    status: "running",
    task: scrub(task).slice(0, 2000),
    ...(modelChoice.model ? { model: `${modelChoice.provider ? `${modelChoice.provider}/` : ""}${modelChoice.model}` } : {}),
    startedAt,
  };
  const updatedTeam = await addTeamMember(team.id, member);

  const controller = new AbortController();
  const goal = `${buildSubagentGoal(preset, task)}\n\nYou are teammate '${name}' in team ${team.id}. You cannot spawn teammates. Use teamMessage and teamTasks with teamId '${team.id}' to talk to the lead and claim shared tasks.`;
  const runPromise = (async () => {
    try {
      const outcome = await runner.runMember(
        {
          tenantId: (host.state as { tenantId?: string }).tenantId ?? "local",
          teamId: team.id,
          memberId: name,
          role: preset.role,
          goal,
          tools: preset.tools,
          readOnly: preset.readOnly,
          forkedContext: true,
          ...(modelChoice.provider ? { provider: modelChoice.provider } : {}),
          ...(modelChoice.model ? { model: modelChoice.model } : {}),
        },
        controller.signal,
      );
      const text = typeof outcome === "string" ? outcome : outcome.text;
      const sessionId = typeof outcome === "string" ? undefined : outcome.sessionId;
      const summary = scrub(text).slice(0, 2000);
      if (controller.signal.aborted) {
        await updateTeamMember(team.id, name, { status: "stopped", summary, endedAt: Date.now(), ...(sessionId ? { sessionId } : {}) });
      } else {
        if (text.trim()) {
          await sendTeamMessage(team.id, name, "lead", summary).catch(() => undefined);
        }
        await updateTeamMember(team.id, name, { status: "done", summary, endedAt: Date.now(), ...(sessionId ? { sessionId } : {}) });
        await deliverTeamSignal(
          leadSessionId,
          "teamEvent",
          `Teammate '${name}' (${preset.id}) finished. Summary: ${summary}`,
          { teamId: team.id, member: name, status: "done" },
        );
      }
    } catch (error) {
      const message = scrub(error instanceof Error ? error.message : String(error)).slice(0, 1000);
      const status = controller.signal.aborted ? "stopped" : "failed";
      await updateTeamMember(team.id, name, { status, summary: message, endedAt: Date.now() }).catch(() => undefined);
      await sendTeamMessage(team.id, name, "lead", `${status === "stopped" ? "Stopped" : "Failed"}: ${message}`).catch(() => undefined);
      await deliverTeamSignal(
        leadSessionId,
        "teamEvent",
        `Teammate '${name}' ${status}: ${message}`,
        { teamId: team.id, member: name, status },
      );
    } finally {
      const runs = activeRuns.get(team.id);
      runs?.delete(name);
      if (runs && runs.size === 0) activeRuns.delete(team.id);
    }
  })();

  const runs = activeRuns.get(team.id) ?? new Map<string, ActiveRun>();
  runs.set(name, { controller, promise: runPromise });
  activeRuns.set(team.id, runs);

  return { team: updatedTeam, member };
}

export async function stopTeammate(teamId: string, memberName: string): Promise<boolean> {
  const run = activeRuns.get(teamId)?.get(memberName);
  if (!run) return false;
  run.controller.abort(new Error("Stopped by lead."));
  await run.promise.catch(() => undefined);
  return true;
}

export async function shutdownTeam(teamId: string, leadSessionId: string, teammateName?: string): Promise<{ stopped: number; team?: TeamRecord }> {
  const team = await readTeam(teamId);
  if (!team) throw new Error(`Team not found: ${teamId}`);
  if (team.leadSessionId !== leadSessionId) throw new Error("Only the team lead can shut down this team.");
  const runs = activeRuns.get(teamId);
  let stopped = 0;
  if (teammateName) {
    const name = normalizeTeammateName(teammateName);
    const run = runs?.get(name);
    if (run) {
      run.controller.abort(new Error("Stopped by lead."));
      await run.promise.catch(() => undefined);
      stopped += 1;
    } else {
      await updateTeamMember(teamId, name, { status: "stopped", endedAt: Date.now() });
    }
    const next = await readTeam(teamId);
    await deliverTeamSignal(leadSessionId, "teamEvent", `Teammate '${name}' stopped by lead.`, { teamId, member: name, status: "stopped" });
    return { stopped, team: next };
  }
  for (const run of runs?.values() ?? []) {
    run.controller.abort(new Error("Team shut down by lead."));
  }
  if (runs) await Promise.allSettled([...runs.values()].map((run) => run.promise));
  stopped = runs?.size ?? 0;
  if (runs) activeRuns.delete(teamId);
  const next = await updateTeam(teamId, (current) => ({
    ...current,
    status: "shutdown",
    members: current.members.map((member) =>
      member.status === "running" || member.status === "idle"
        ? { ...member, status: "stopped" as const, endedAt: Date.now(), summary: member.summary ?? "Team shut down." }
        : member,
    ),
  }));
  await deliverTeamSignal(
    leadSessionId,
    "teamEvent",
    `Team ${teamId} shut down (${stopped} running teammate(s) stopped). Shared tasks stay saved; teammates stay stopped after resume.`,
    { teamId, status: "shutdown" },
  );
  // Shared tasks live in the canonical task store (threadId team:<teamId>) and remain.
  await removeTeamFiles(teamId).catch(() => undefined);
  return { stopped, team: next ?? undefined };
}

export function activeTeammateRuns(teamId: string): string[] {
  return [...(activeRuns.get(teamId)?.keys() ?? [])];
}
