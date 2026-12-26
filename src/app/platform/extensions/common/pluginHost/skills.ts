/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome, defaultAgentWorkspace } from "@app/storage";
import {
  loadSkills as ninsorAgentLoadSkills,
  loadSkillsFromDir as ninsorAgentLoadSkillsFromDir,
  formatSkillsForPrompt as ninsorAgentFormatSkillsForPrompt,
  type Skill,
  type LoadSkillsResult,
} from "@earendil-works/pi-coding-agent";

function defaultAgentDir(): string {
  return agentHome();
}

export type { Skill, LoadSkillsResult };

export async function loadSkillsFromDir(options: {
  dir: string;
  source: string;
}): Promise<LoadSkillsResult> {
  return ninsorAgentLoadSkillsFromDir(options);
}

export async function loadSkills(options?: {
  cwd?: string;
  agentDir?: string;
  skillPaths?: string[];
  includeDefaults?: boolean;
}): Promise<LoadSkillsResult> {
  return ninsorAgentLoadSkills({
    cwd: options?.cwd ?? defaultAgentWorkspace(),
    agentDir: options?.agentDir ?? defaultAgentDir(),
    skillPaths: options?.skillPaths ?? [],
    includeDefaults: options?.includeDefaults ?? true,
  });
}

export function formatForAgentPrompt(
  skills: Skill[],
  fileReadTool: "read" | "bash" = "read",
): string {
  return ninsorAgentFormatSkillsForPrompt(skills, fileReadTool);
}
